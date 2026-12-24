import { connection } from "next/server";

/**
 * Publik: länk till källkoden för den version som körs (AGPL-3.0 §13).
 * Driftar du en ändrad version ska SOURCE_CODE_URL peka på källkoden för just den.
 */
export async function GET() {
  await connection();
  const url = process.env.SOURCE_CODE_URL?.trim();
  if (url && /^https?:\/\//i.test(url)) {
    return Response.redirect(url, 302);
  }
  return new Response(
    "Hemlix är fri programvara under GNU AGPL-3.0, men länken till källkoden är inte konfigurerad.\n" +
      "Administratör: sätt SOURCE_CODE_URL i .env.\n",
    { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } },
  );
}
