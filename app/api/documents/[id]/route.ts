import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, requireUserId } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import { getAnalysis, getItems, getOwnedDocument, publicDoc } from "@/lib/documents";
import { getSettings } from "@/lib/settings";

export async function GET(_request: Request, ctx: RouteContext<"/api/documents/[id]">) {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    const doc = publicDoc(await getOwnedDocument(id, userId));
    const review = doc.status === "review";
    const [pages, items, grounds, settings] = await Promise.all([
      review ? getAnalysis(id) : Promise.resolve(null),
      getItems(id),
      query<{ code: string; title: string }>("SELECT code, title FROM legal_grounds ORDER BY code"),
      getSettings(userId),
    ]);
    return Response.json({ document: doc, pages, items, legalGrounds: grounds, defaultGrounds: settings.default_grounds });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/documents/[id]">) {
  try {
    const userId = await requireUserId();
    const { id } = await ctx.params;
    const doc = await getOwnedDocument(id, userId);
    await execute("DELETE FROM documents WHERE id = ?", [id]);
    await logAudit(userId, id, "document_deleted", { filename: doc.filename, status: doc.status }, clientIp(request));
    return new Response(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
