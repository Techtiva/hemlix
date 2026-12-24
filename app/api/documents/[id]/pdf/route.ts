import { errorResponse, HttpError, requireUserId } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { getOwnedDocument } from "@/lib/documents";

/** Arbetskopian som visas i granskningsvyn. Finns bara tills dokumentet maskerats. */
export async function GET(_request: Request, ctx: RouteContext<"/api/documents/[id]/pdf">) {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    await getOwnedDocument(id, userId);
    const row = await queryOne<{ working_pdf: Buffer | null }>("SELECT working_pdf FROM documents WHERE id = ?", [id]);
    if (!row?.working_pdf) throw new HttpError(404, "Arbetskopian finns inte längre");
    return new Response(new Uint8Array(row.working_pdf), {
      headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
