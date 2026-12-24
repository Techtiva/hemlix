import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireUserId } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { getOwnedDocument } from "@/lib/documents";

export async function GET(request: Request, ctx: RouteContext<"/api/documents/[id]/download">) {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    const doc = await getOwnedDocument(id, userId);
    if (doc.status !== "redacted") throw new HttpError(409, "Dokumentet är inte maskerat än");
    const row = await queryOne<{ redacted_pdf: Buffer | null }>("SELECT redacted_pdf FROM documents WHERE id = ?", [id]);
    if (!row?.redacted_pdf) throw new HttpError(410, "Dokumentet har rensats");

    await logAudit(userId, id, "document_downloaded", { filename: doc.filename }, clientIp(request));
    const name = `${doc.filename.replace(/\.(pdf|docx?|)$/i, "")}_maskerad.pdf`;
    return new Response(new Uint8Array(row.redacted_pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
