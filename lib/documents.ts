import type { PoolConnection } from "mysql2/promise";
import { HttpError } from "./auth";
import { query, queryOne } from "./db";
import type { EnginePage, RedactBox } from "./engine";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const RETENTION_DAYS = Number(process.env.RETENTION_DAYS ?? 30);

export type DocStatus = "analyzing" | "review" | "redacted" | "failed";
export type Decision = "suggested" | "accepted" | "rejected" | "added";

export type DocumentRow = {
  id: string;
  user_id: number;
  filename: string;
  mime: string;
  page_count: number;
  has_text_layer: number;
  status: DocStatus;
  created_at: Date;
  redacted_at: Date | null;
  expires_at: Date | null;
};

export type ItemDto = {
  id: number;
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  word_ids: string[] | null;
  category: string;
  source: "auto" | "manual";
  score: number | null;
  decision: Decision;
  legal_ground: string | null;
};

export const ACTIVE: Decision[] = ["suggested", "accepted", "added"];

const DOC_COLUMNS =
  "id, user_id, filename, mime, page_count, has_text_layer, status, created_at, redacted_at, expires_at";

export async function getOwnedDocument(id: string, userId: number): Promise<DocumentRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "Dokumentet finns inte");
  const doc = await queryOne<DocumentRow>(`SELECT ${DOC_COLUMNS} FROM documents WHERE id = ?`, [id]);
  if (!doc || doc.user_id !== userId) throw new HttpError(404, "Dokumentet finns inte");
  return doc;
}

/** Tar bort interna fält innan dokumentet skickas till klienten. */
export function publicDoc(doc: DocumentRow): Omit<DocumentRow, "user_id"> {
  const copy: Partial<DocumentRow> = { ...doc };
  delete copy.user_id;
  return copy as Omit<DocumentRow, "user_id">;
}

export async function listDocuments(userId: number): Promise<DocumentRow[]> {
  return query<DocumentRow>(
    `SELECT ${DOC_COLUMNS} FROM documents WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`,
    [userId],
  );
}

type ItemRow = Omit<ItemDto, "word_ids" | "score"> & { word_ids: string | string[] | null; score: string | null };

/** mysql2 kan leverera JSON-kolumner antingen som sträng eller redan tolkade, beroende på server/typ. */
export function parseJsonColumn<T>(v: unknown): T | null {
  if (v == null) return null;
  if (typeof v === "string") return JSON.parse(v) as T;
  if (Buffer.isBuffer(v)) return JSON.parse(v.toString("utf8")) as T;
  return v as T;
}

function toDto(r: ItemRow): ItemDto {
  return {
    ...r,
    id: Number(r.id),
    word_ids: parseJsonColumn<string[]>(r.word_ids),
    score: r.score == null ? null : Number(r.score),
  };
}

export async function getItems(documentId: string, conn?: PoolConnection): Promise<ItemDto[]> {
  const sql = `SELECT id, page, x0, y0, x1, y1, word_ids, category, source, score, decision, legal_ground
               FROM redaction_items WHERE document_id = ? ORDER BY page, y0, x0`;
  if (conn) {
    const [rows] = await conn.query(sql, [documentId]);
    return (rows as ItemRow[]).map(toDto);
  }
  return (await query<ItemRow>(sql, [documentId])).map(toDto);
}

export async function getAnalysis(documentId: string): Promise<EnginePage[] | null> {
  const row = await queryOne<{ analysis: unknown }>("SELECT analysis FROM documents WHERE id = ?", [documentId]);
  return parseJsonColumn<EnginePage[]>(row?.analysis);
}

export function unionBox(pages: EnginePage[], page: number, wordIds: string[]) {
  const words = pages[page]?.words.filter((w) => wordIds.includes(w.id)) ?? [];
  if (!words.length) return null;
  return {
    x0: Math.min(...words.map((w) => w.bbox[0])),
    y0: Math.min(...words.map((w) => w.bbox[1])),
    x1: Math.max(...words.map((w) => w.bbox[2])),
    y1: Math.max(...words.map((w) => w.bbox[3])),
  };
}

/** Rutor som ska brännas in: varje ord för sig (så att radbrytningar inte täcker för mycket) + fria ytor. */
export function boxesFor(items: ItemDto[], pages: EnginePage[]): RedactBox[] {
  const pad = 0.5;
  const boxes: RedactBox[] = [];
  for (const it of items) {
    if (it.word_ids?.length) {
      const words = pages[it.page]?.words ?? [];
      for (const w of words) {
        if (it.word_ids.includes(w.id)) {
          boxes.push({ page: it.page, x0: w.bbox[0] - pad, y0: w.bbox[1] - pad, x1: w.bbox[2] + pad, y1: w.bbox[3] + pad, kind: "word" });
        }
      }
    } else {
      boxes.push({ page: it.page, x0: it.x0, y0: it.y0, x1: it.x1, y1: it.y1, kind: "area" });
    }
  }
  return boxes;
}

/** Filtyp avgörs av filens innehåll (magiska bytes), inte av vad klienten påstår. */
export function sniffType(data: Uint8Array, filename: string): "pdf" | "docx" | "doc" | null {
  const head = Array.from(data.subarray(0, 8));
  const lower = filename.toLowerCase();
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return "pdf";
  if (head[0] === 0x50 && head[1] === 0x4b && lower.endsWith(".docx")) return "docx";
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (ole.every((b, i) => head[i] === b) && lower.endsWith(".doc")) return "doc";
  return null;
}

export function safeFilename(name: string): string {
  const base = name.replace(/[\/]/g, "_").replace(/[\u0000-\u001f]/g, "").trim();
  return (base || "dokument").slice(0, 200);
}
