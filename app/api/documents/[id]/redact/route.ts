import { createHash } from "node:crypto";
import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireUserId } from "@/lib/auth";
import { queryOne, tx } from "@/lib/db";
import { ACTIVE, boxesFor, getAnalysis, getItems, getOwnedDocument, RETENTION_DAYS } from "@/lib/documents";
import { redactPdf } from "@/lib/engine";

export async function POST(request: Request, ctx: RouteContext<"/api/documents/[id]/redact">) {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    const doc = await getOwnedDocument(id, userId);
    if (doc.status !== "review") throw new HttpError(409, "Dokumentet är redan maskerat");

    const [pages, items, row] = await Promise.all([
      getAnalysis(id),
      getItems(id),
      queryOne<{ working_pdf: Buffer | null }>("SELECT working_pdf FROM documents WHERE id = ?", [id]),
    ]);
    if (!row?.working_pdf || !pages) throw new HttpError(410, "Arbetskopian finns inte längre – ladda upp dokumentet igen");

    const active = items.filter((i) => ACTIVE.includes(i.decision));
    const missingGround = active.filter((i) => !i.legal_ground);
    if (missingGround.length) {
      throw new HttpError(400, `${missingGround.length} markering(ar) saknar grund för maskering`);
    }

    const redacted = await redactPdf(new Uint8Array(row.working_pdf), boxesFor(active, pages));
    const sha256 = createHash("sha256").update(redacted).digest("hex");

    const byCategory: Record<string, number> = {};
    const byGround: Record<string, number> = {};
    for (const i of active) {
      byCategory[i.category] = (byCategory[i.category] ?? 0) + 1;
      byGround[i.legal_ground!] = (byGround[i.legal_ground!] ?? 0) + 1;
    }

    await tx(async (conn) => {
      await conn.query(
        `UPDATE documents SET status = 'redacted', redacted_pdf = ?, redacted_sha256 = ?,
           working_pdf = NULL, analysis = NULL, redacted_at = NOW(),
           expires_at = NOW() + INTERVAL ? DAY
         WHERE id = ?`,
        [Buffer.from(redacted), sha256, RETENTION_DAYS, id],
      );
      // Förslag som lämnats orörda räknas som godkända av den som maskerar.
      await conn.query(
        `UPDATE redaction_items SET decision = 'accepted', decided_by = ?, decided_at = NOW()
         WHERE document_id = ? AND decision = 'suggested'`,
        [userId, id],
      );
      await logAudit(
        userId, id, "document_redacted",
        { filename: doc.filename, masked: active.length, rejected: items.length - active.length, byCategory, byGround, sha256 },
        clientIp(request), conn,
      );
    });

    return Response.json({ ok: true, sha256 });
  } catch (err) {
    return errorResponse(err);
  }
}
