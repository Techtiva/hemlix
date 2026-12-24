import { connection } from "next/server";
import { assetResponse } from "@/lib/branding";

/** Favicon: egen favicon → egen logga → Hemlix-ikonen. */
export async function GET(request: Request) {
  await connection();
  return assetResponse(request, "favicon", "logo");
}
