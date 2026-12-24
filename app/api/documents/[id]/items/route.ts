import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireUserId } from "@/lib/auth";
import { queryOne, tx } from "@/lib/db";
import { getAnalysis, getItems, getOwnedDocument, unionBox } from "@/lib/documents";
import { CATEGORIES } from "@/lib/categories";

type Op =
  | { op: "set"; id: number; decision?: "accepted" | "rejected"; legal_ground?: string; category?: string }
  | { op: "add"; page: number; word_ids?: string[]; rect?: { x0: number; y0: number; x1: number; y1: number }; category?: string; legal_ground?: string }
  | { op: "remove"; id: number };

const MAX_OPS = 500;

export async function PATCH(request: Request, ctx: RouteContext<"/api/documents/[id]/items">) {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    const doc = await getOwnedDocument(id, userId);
    if (doc.status !== "review") throw new HttpError(409, "Dokumentet är redan maskerat");

    const body = (await request.json()) as { ops?: Op[] };
    const ops = Array.isArray(body.ops) ? body.ops.slice(0, MAX_OPS) : [];
    if (!ops.length) throw new HttpError(400, "Inga ändringar");

    const pages = (await getAnalysis(id)) ?? [];
    const validGround = async (g?: string) =>
      g ? Boolean(await queryOne("SELECT code FROM legal_grounds WHERE code = ?", [g])) : true;
    const validCategory = (c?: string) => !c || c in CATEGORIES;

    const summary = { set: 0, added: 0, removed: 0 };
    const items = await tx(async (conn) => {
      for (const op of ops) {
        if (op.op === "set") {
          if (!(await validGround(op.legal_ground)) || !validCategory(op.category)) throw new HttpError(400, "Ogiltig grund/kategori");
          const decision = op.decision === "accepted" || op.decision === "rejected" ? op.decision : null;
          await conn.query(
            `UPDATE redaction_items SET
               decision = COALESCE(?, decision),
               legal_ground = COALESCE(?, legal_ground),
               category = COALESCE(?, category),
               decided_by = ?, decided_at = NOW()
             WHERE id = ? AND document_id = ? AND source = 'auto'`,
            [decision, op.legal_ground ?? null, op.category ?? null, userId, op.id, id],
          );
          // Manuella markeringar kan bara få ny grund/kategori
          await conn.query(
            `UPDATE redaction_items SET legal_ground = COALESCE(?, legal_ground), category = COALESCE(?, category),
               decided_by = ?, decided_at = NOW()
             WHERE id = ? AND document_id = ? AND source = 'manual'`,
            [op.legal_ground ?? null, op.category ?? null, userId, op.id, id],
          );
          summary.set++;
        } else if (op.op === "add") {
          if (!Number.isInteger(op.page) || op.page < 0 || op.page >= doc.page_count) throw new HttpError(400, "Ogiltig sida");
          if (!(await validGround(op.legal_ground)) || !validCategory(op.category)) throw new HttpError(400, "Ogiltig grund/kategori");
          let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
          let wordIds: string[] | null = null;
          if (op.word_ids?.length) {
            wordIds = op.word_ids.filter((w) => typeof w === "string" && w.startsWith(`${op.page}-`));
            box = unionBox(pages, op.page, wordIds);
          } else if (op.rect) {
            const r = op.rect;
            const vals = [r.x0, r.y0, r.x1, r.y1].map(Number);
            if (vals.some((v) => !Number.isFinite(v))) throw new HttpError(400, "Ogiltig yta");
            box = { x0: Math.min(vals[0], vals[2]), y0: Math.min(vals[1], vals[3]), x1: Math.max(vals[0], vals[2]), y1: Math.max(vals[1], vals[3]) };
          }
          if (!box) throw new HttpError(400, "Markeringen saknar ord eller yta");
          await conn.query(
            `INSERT INTO redaction_items
               (document_id, page, x0, y0, x1, y1, word_ids, category, source, score, decision, legal_ground, decided_by, decided_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', NULL, 'added', ?, ?, NOW())`,
            [id, op.page, box.x0, box.y0, box.x1, box.y1, wordIds ? JSON.stringify(wordIds) : null,
             op.category ?? "MANUELL", op.legal_ground ?? null, userId],
          );
          summary.added++;
        } else if (op.op === "remove") {
          await conn.query("DELETE FROM redaction_items WHERE id = ? AND document_id = ? AND source = 'manual'", [op.id, id]);
          summary.removed++;
        }
      }
      await logAudit(userId, id, "items_changed", summary, clientIp(request), conn);
      return getItems(id, conn);
    });

    return Response.json({ items });
  } catch (err) {
    return errorResponse(err);
  }
}
