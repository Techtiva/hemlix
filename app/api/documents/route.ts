import { randomUUID } from "node:crypto";
import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireUserId } from "@/lib/auth";
import { tx } from "@/lib/db";
import { listDocuments, MAX_UPLOAD_BYTES, publicDoc, safeFilename, sniffType, unionBox } from "@/lib/documents";
import { analyzePdf, convertToPdf, normalizePdf } from "@/lib/engine";
import { getSettings } from "@/lib/settings";

export async function GET() {
  try {
    const userId = await requireUserId();
    const docs = await listDocuments(userId);
    return Response.json({ documents: docs.map(publicDoc) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireUserId();
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Ingen fil skickades");
    if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, "Filen är större än 50 MB");

    const filename = safeFilename(file.name);
    const raw = new Uint8Array(await file.arrayBuffer());
    const kind = sniffType(raw, filename);
    if (!kind) throw new HttpError(415, "Endast PDF, DOCX och DOC stöds");

    const pdf = await normalizePdf(kind === "pdf" ? raw : await convertToPdf(raw, filename));
    const settings = await getSettings(userId);
    const analysis = await analyzePdf(pdf, {
      categories: settings.categories,
      min_score: settings.min_score,
      custom_terms: settings.custom_terms,
      exclude_terms: settings.exclude_terms,
      sensitive_terms: settings.sensitive_terms,
    });

    const id = randomUUID();
    const counts: Record<string, number> = {};
    await tx(async (conn) => {
      await conn.query(
        `INSERT INTO documents (id, user_id, filename, mime, page_count, has_text_layer, status, analysis, working_pdf)
         VALUES (?, ?, ?, ?, ?, ?, 'review', ?, ?)`,
        [
          id,
          userId,
          filename,
          kind,
          analysis.page_count,
          analysis.has_text_layer ? 1 : 0,
          JSON.stringify(analysis.pages),
          Buffer.from(pdf),
        ],
      );
      const rows = analysis.suggestions.flatMap((s) => {
        const box = unionBox(analysis.pages, s.page, s.word_ids);
        if (!box) return [];
        counts[s.category] = (counts[s.category] ?? 0) + 1;
        return [[
          id, s.page, box.x0, box.y0, box.x1, box.y1, JSON.stringify(s.word_ids), s.category, "auto", s.score,
          "suggested", settings.default_grounds[s.category] ?? null,
        ]];
      });
      if (rows.length) {
        await conn.query(
          `INSERT INTO redaction_items
             (document_id, page, x0, y0, x1, y1, word_ids, category, source, score, decision, legal_ground)
           VALUES ?`,
          [rows],
        );
      }
      await logAudit(
        userId, id, "document_uploaded",
        { filename, type: kind, pages: analysis.page_count, suggestions: counts, ner: analysis.ner_enabled },
        clientIp(request), conn,
      );
    });

    return Response.json({ id, has_text_layer: analysis.has_text_layer }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
