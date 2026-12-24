import { errorResponse, requireAdmin } from "@/lib/auth";
import { getBranding } from "@/lib/branding";

export async function GET() {
  try {
    await requireAdmin();
    return Response.json(await getBranding(true));
  } catch (err) {
    return errorResponse(err);
  }
}
