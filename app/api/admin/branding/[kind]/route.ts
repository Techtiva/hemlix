import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireAdmin } from "@/lib/auth";
import {
  deleteAsset, getBranding, MAX_ASSET_BYTES, saveAsset, sniffImage, svgProblem, type AssetKind,
} from "@/lib/branding";

function kindOf(v: string): AssetKind {
  if (v === "logo" || v === "favicon") return v;
  throw new HttpError(404, "Okänd bildtyp");
}

/** Ladda upp logga eller favicon (multipart, fält "file"). */
export async function POST(request: Request, ctx: RouteContext<"/api/admin/branding/[kind]">) {
  try {
    const admin = await requireAdmin();
    const kind = kindOf((await ctx.params).kind);
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Ingen fil skickades");
    if (file.size > MAX_ASSET_BYTES) throw new HttpError(413, "Bilden får vara högst 1 MB");
    const data = new Uint8Array(await file.arrayBuffer());
    const mime = sniffImage(data);
    if (!mime) throw new HttpError(415, "Endast PNG, JPEG, WebP, SVG och ICO stöds");
    if (mime === "image/x-icon" && kind === "logo") throw new HttpError(415, "ICO stöds bara som favicon");
    if (mime === "image/svg+xml") {
      const problem = svgProblem(data);
      if (problem) throw new HttpError(400, problem);
    }
    await saveAsset(kind, mime, data);
    await logAudit(admin.id, null, "branding_changed", { asset: kind, mime, bytes: data.length }, clientIp(request));
    return Response.json(await getBranding(true));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/admin/branding/[kind]">) {
  try {
    const admin = await requireAdmin();
    const kind = kindOf((await ctx.params).kind);
    await deleteAsset(kind);
    await logAudit(admin.id, null, "branding_changed", { asset: kind, removed: true }, clientIp(request));
    return Response.json(await getBranding(true));
  } catch (err) {
    return errorResponse(err);
  }
}
