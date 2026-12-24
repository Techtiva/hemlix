import { clientIp, logAudit } from "@/lib/audit";
import { resolveRole } from "@/lib/auth";
import { createHash } from "node:crypto";
import { baseUrl, getAuthConfig, isUsable } from "@/lib/authConfig";
import { getSaml, samlAttr } from "@/lib/saml";
import { createLoginTicket, upsertExternalUser } from "@/lib/users";

/**
 * Assertion Consumer Service: IdP:n postar SAML-svaret hit. Efter validering skapas en
 * engångsbiljett som /login/saml löser in mot en vanlig next-auth-session.
 */
export async function POST(request: Request) {
  const fail = (error: string) => Response.redirect(new URL(`/login?error=${error}`, baseUrl()), 303);
  const cfg = await getAuthConfig();
  if (!isUsable(cfg, "saml")) return fail("SamlDisabled");

  const form = await request.formData();
  const container: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") container[k] = v;

  let profile;
  try {
    ({ profile } = await getSaml(cfg).validatePostResponseAsync(container));
  } catch (err) {
    console.error("[saml] ogiltigt svar:", (err as Error).message);
    await logAudit(null, null, "login_failed", { provider: "saml", reason: "invalid_response" }, clientIp(request));
    return fail("SamlInvalid");
  }
  if (!profile?.nameID) return fail("SamlInvalid");

  const s = cfg.saml;
  const role = resolveRole(samlAttr(profile, s.roleAttribute), s.adminRoleValue, s.userRoleValue, s.requireRole);
  if (!role) {
    await logAudit(null, null, "login_failed", { provider: "saml", reason: "no_role" }, clientIp(request));
    return fail("NoRole");
  }
  const email = samlAttr(profile, s.emailAttribute)[0] ?? profile.email ?? profile.mail ?? null;
  const name = samlAttr(profile, s.nameAttribute)[0] ?? null;
  const subject = createHash("sha256").update(`${profile.issuer}|${profile.nameID}`).digest("hex");
  const user = await upsertExternalUser("saml", `saml:${subject}`, email, name, role);
  if (user.disabled) return fail("AccountDisabled");

  await logAudit(user.id, null, "login", { provider: "saml", role }, clientIp(request));
  const ticket = await createLoginTicket(user.id);
  const relay = container.RelayState?.startsWith("/") && !container.RelayState.startsWith("//") ? container.RelayState : "/";
  const target = new URL("/login/saml", baseUrl());
  target.searchParams.set("ticket", ticket);
  target.searchParams.set("callbackUrl", relay);
  return Response.redirect(target, 303);
}
