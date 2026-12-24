import { SAML, ValidateInResponseTo, type Profile } from "@node-saml/node-saml";
import { baseUrl, samlSpEntityId, type AuthConfig } from "./authConfig";

/** Normaliserar ett certifikat (PEM eller ren base64) till det format node-saml förväntar sig. */
function normalizeCert(cert: string): string {
  return cert
    .replace(/-----BEGIN CERTIFICATE-----/g, "")
    .replace(/-----END CERTIFICATE-----/g, "")
    .replace(/\s+/g, "");
}

const instances = globalThis as unknown as { __saml?: { key: string; saml: SAML } };

/** En SAML-instans per konfiguration (behåller cache för InResponseTo mellan login och ACS). */
export function getSaml(cfg: AuthConfig): SAML {
  const s = cfg.saml;
  const key = JSON.stringify([s.entryPoint, s.idpIssuer, s.idpCert, samlSpEntityId(cfg), baseUrl()]);
  if (instances.__saml?.key === key) return instances.__saml.saml;
  const saml = new SAML({
    entryPoint: s.entryPoint,
    issuer: samlSpEntityId(cfg),
    audience: samlSpEntityId(cfg),
    callbackUrl: `${baseUrl()}/api/saml/acs`,
    idpCert: normalizeCert(s.idpCert),
    idpIssuer: s.idpIssuer || undefined,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: 10 * 60 * 1000,
    acceptedClockSkewMs: 60_000,
    identifierFormat: null,
    disableRequestedAuthnContext: true,
  });
  instances.__saml = { key, saml };
  return saml;
}

/** Läser ett attribut (kan vara sträng eller lista) ur SAML-profilen. */
export function samlAttr(profile: Profile, name: string): string[] {
  if (!name) return [];
  const v = (profile as unknown as Record<string, unknown>)[name];
  if (Array.isArray(v)) return v.map(String);
  return v == null ? [] : [String(v)];
}
