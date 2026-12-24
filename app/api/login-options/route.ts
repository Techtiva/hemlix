import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { devLoginEnabled } from "@/lib/auth";
import { getAuthConfig, isUsable, METHOD_IDS, PROVIDER_ID } from "@/lib/authConfig";

/**
 * Publik: vilka inloggningsmetoder som finns och vilka som visas på inloggningssidan.
 * Dolda men aktiverade metoder nås via /login?method=<id>.
 */
export async function GET() {
  try {
    await connection();
    const cfg = await getAuthConfig();
    const methods = METHOD_IDS.filter((m) => isUsable(cfg, m)).map((m) => ({
      id: m,
      providerId: PROVIDER_ID[m],
      label: cfg[m].label,
      visible: cfg[m].showOnLogin,
    }));
    if (devLoginEnabled) {
      methods.push({ id: "dev" as never, providerId: "dev-login", label: "Logga in som utvecklare", visible: true });
    }
    return Response.json({ methods }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    unstable_rethrow(err);
    console.error(err);
    return Response.json({ methods: [], error: "Konfigurationen kunde inte läsas" }, { status: 500 });
  }
}
