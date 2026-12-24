import { baseUrl, getAuthConfig, isUsable } from "@/lib/authConfig";
import { getSaml } from "@/lib/saml";

/** Startar SAML-inloggning: skickar användaren till IdP:n med en AuthnRequest. */
export async function GET(request: Request) {
  const cfg = await getAuthConfig();
  if (!isUsable(cfg, "saml")) return Response.redirect(new URL("/login?error=SamlDisabled", baseUrl()));
  const callbackUrl = new URL(request.url).searchParams.get("callbackUrl") ?? "/";
  const relay = callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/";
  const url = await getSaml(cfg).getAuthorizeUrlAsync(relay, undefined, {});
  return Response.redirect(url, 302);
}
