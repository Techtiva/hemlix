import { connection } from "next/server";
import { getAuthConfig } from "@/lib/authConfig";
import { getSaml } from "@/lib/saml";

/** SP-metadata att registrera hos IdP:n. */
export async function GET() {
  await connection();
  const cfg = await getAuthConfig();
  if (!cfg.saml.idpCert || !cfg.saml.entryPoint) {
    return new Response("SAML är inte konfigurerat (IdP SSO-URL och certifikat krävs).", { status: 404 });
  }
  const xml = getSaml(cfg).generateServiceProviderMetadata(null, null);
  return new Response(xml, { headers: { "Content-Type": "application/samlmetadata+xml; charset=utf-8" } });
}
