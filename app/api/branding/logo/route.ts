import { connection } from "next/server";
import { assetResponse } from "@/lib/branding";

export async function GET(request: Request) {
  await connection();
  return assetResponse(request, "logo");
}
