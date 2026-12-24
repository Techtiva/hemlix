import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { getBranding } from "@/lib/branding";
import { NO_CUSTOM_BRANDING } from "@/lib/brandingShared";

/** Publik: versioner för egen logga/favicon (behövs även på inloggningssidan). */
export async function GET() {
  try {
    await connection();
    return Response.json(await getBranding(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    unstable_rethrow(err);
    console.error(err);
    return Response.json(NO_CUSTOM_BRANDING);
  }
}
