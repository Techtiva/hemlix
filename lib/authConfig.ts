import { decryptSecret, encryptSecret } from "./crypto";
import { execute, queryOne } from "./db";

/** Inloggningskonfiguration. Sparas som JSON i app_settings (name = 'auth'); hemligheter krypteras. */
export type MethodBase = { enabled: boolean; showOnLogin: boolean; label: string };

export type EntraConfig = MethodBase & {
  clientId: string;
  tenantId: string;
  clientSecret: string; // krypterad i databasen
  adminRole: string;
  userRole: string;
  requireRole: boolean;
};

export type SamlConfig = MethodBase & {
  entryPoint: string; // IdP:s SSO-URL
  idpIssuer: string; // IdP:s entity ID (valfritt men rekommenderat)
  idpCert: string; // IdP:s signeringscertifikat (PEM eller base64)
  spEntityId: string; // tomt = {NEXTAUTH_URL}/api/saml/metadata
  roleAttribute: string;
  adminRoleValue: string;
  userRoleValue: string;
  requireRole: boolean;
  emailAttribute: string;
  nameAttribute: string;
};

export type LocalConfig = MethodBase;

export type AuthConfig = { entra: EntraConfig; saml: SamlConfig; local: LocalConfig };

export type MethodId = keyof AuthConfig;
export const METHOD_IDS: MethodId[] = ["entra", "saml", "local"];

/** Provider-id i next-auth för respektive metod. */
export const PROVIDER_ID: Record<MethodId, string> = { entra: "azure-ad", saml: "saml", local: "local" };

const SETTINGS_NAME = "auth";
const CACHE_MS = 15_000;
const cache = globalThis as unknown as { __authConfig?: { at: number; value: AuthConfig } };

function envDefaults(): AuthConfig {
  const env = process.env;
  return {
    entra: {
      enabled: Boolean(env.AZURE_AD_CLIENT_ID && env.AZURE_AD_CLIENT_SECRET),
      showOnLogin: true,
      label: "Logga in med Microsoft",
      clientId: env.AZURE_AD_CLIENT_ID ?? "",
      tenantId: env.AZURE_AD_TENANT_ID ?? "",
      clientSecret: env.AZURE_AD_CLIENT_SECRET ?? "",
      adminRole: "Admin",
      userRole: "User",
      requireRole: false,
    },
    saml: {
      enabled: false,
      showOnLogin: true,
      label: "Logga in med SAML",
      entryPoint: "",
      idpIssuer: "",
      idpCert: "",
      spEntityId: "",
      roleAttribute: "http://schemas.microsoft.com/ws/2008/06/identity/claims/role",
      adminRoleValue: "Admin",
      userRoleValue: "User",
      requireRole: false,
      emailAttribute: "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
      nameAttribute: "http://schemas.microsoft.com/identity/claims/displayname",
    },
    local: {
      enabled: Boolean(env.BOOTSTRAP_ADMIN_USERNAME),
      showOnLogin: true,
      label: "Logga in med användarnamn och lösenord",
    },
  };
}

function merge(stored: Partial<AuthConfig> | null): AuthConfig {
  const d = envDefaults();
  const cfg: AuthConfig = {
    entra: { ...d.entra, ...(stored?.entra ?? {}) },
    saml: { ...d.saml, ...(stored?.saml ?? {}) },
    local: { ...d.local, ...(stored?.local ?? {}) },
  };
  try {
    cfg.entra.clientSecret = cfg.entra.clientSecret ? decryptSecret(cfg.entra.clientSecret) : "";
  } catch {
    console.error("Entra client secret kunde inte dekrypteras – kontrollera CONFIG_ENCRYPTION_KEY");
    cfg.entra.clientSecret = "";
  }
  // Fallback till .env om inget sparats
  if (!cfg.entra.clientSecret) cfg.entra.clientSecret = process.env.AZURE_AD_CLIENT_SECRET ?? "";
  // Nödläge: tvinga på lokal inloggning oavsett sparad konfiguration
  if (process.env.AUTH_FORCE_LOCAL === "true") cfg.local = { ...cfg.local, enabled: true, showOnLogin: true };
  return cfg;
}

export async function getAuthConfig(fresh = false): Promise<AuthConfig> {
  const hit = cache.__authConfig;
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const row = await queryOne<{ value: string }>("SELECT value FROM app_settings WHERE name = ?", [SETTINGS_NAME]);
  const value = merge(row ? (JSON.parse(row.value) as Partial<AuthConfig>) : null);
  cache.__authConfig = { at: Date.now(), value };
  return value;
}

export async function saveAuthConfig(cfg: AuthConfig, userId: number): Promise<void> {
  const toStore: AuthConfig = {
    ...cfg,
    entra: { ...cfg.entra, clientSecret: cfg.entra.clientSecret ? encryptSecret(cfg.entra.clientSecret) : "" },
  };
  await execute(
    `INSERT INTO app_settings (name, value, updated_by) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)`,
    [SETTINGS_NAME, JSON.stringify(toStore), userId],
  );
  cache.__authConfig = undefined;
}

/** Konfiguration utan hemligheter, för adminsidan. */
export function maskConfig(cfg: AuthConfig) {
  return {
    ...cfg,
    entra: { ...cfg.entra, clientSecret: "", hasClientSecret: Boolean(cfg.entra.clientSecret) },
  };
}

export function isUsable(cfg: AuthConfig, m: MethodId): boolean {
  if (!cfg[m].enabled) return false;
  if (m === "entra") return Boolean(cfg.entra.clientId && cfg.entra.tenantId && cfg.entra.clientSecret);
  if (m === "saml") return Boolean(cfg.saml.entryPoint && cfg.saml.idpCert);
  return true;
}

export function baseUrl(): string {
  return (process.env.NEXTAUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export function samlSpEntityId(cfg: AuthConfig): string {
  return cfg.saml.spEntityId || `${baseUrl()}/api/saml/metadata`;
}

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const bool = (v: unknown) => v === true;

/**
 * Validerar och normaliserar inskickad konfiguration. Tomt clientSecret betyder "behåll befintligt".
 * Returnerar felmeddelanden om konfigurationen skulle låsa ute alla.
 */
export function sanitizeAuthConfig(
  input: unknown,
  current: AuthConfig,
  opts: { allowNoMethods?: boolean } = {},
): { config: AuthConfig; errors: string[] } {
  const i = (input ?? {}) as Record<string, Record<string, unknown>>;
  const e = i.entra ?? {};
  const s = i.saml ?? {};
  const l = i.local ?? {};
  const config: AuthConfig = {
    entra: {
      enabled: bool(e.enabled),
      showOnLogin: bool(e.showOnLogin),
      label: str(e.label, 100) || current.entra.label,
      clientId: str(e.clientId, 100),
      tenantId: str(e.tenantId, 100),
      clientSecret: str(e.clientSecret, 500) || current.entra.clientSecret,
      adminRole: str(e.adminRole, 100) || "Admin",
      userRole: str(e.userRole, 100) || "User",
      requireRole: bool(e.requireRole),
    },
    saml: {
      enabled: bool(s.enabled),
      showOnLogin: bool(s.showOnLogin),
      label: str(s.label, 100) || current.saml.label,
      entryPoint: str(s.entryPoint, 1000),
      idpIssuer: str(s.idpIssuer, 500),
      idpCert: str(s.idpCert, 20000),
      spEntityId: str(s.spEntityId, 500),
      roleAttribute: str(s.roleAttribute, 300),
      adminRoleValue: str(s.adminRoleValue, 100) || "Admin",
      userRoleValue: str(s.userRoleValue, 100) || "User",
      requireRole: bool(s.requireRole),
      emailAttribute: str(s.emailAttribute, 300),
      nameAttribute: str(s.nameAttribute, 300),
    },
    local: {
      enabled: bool(l.enabled),
      showOnLogin: bool(l.showOnLogin),
      label: str(l.label, 100) || current.local.label,
    },
  };

  const errors: string[] = [];
  if (config.entra.enabled && !(config.entra.clientId && config.entra.tenantId && config.entra.clientSecret)) {
    errors.push("Entra ID: Client ID, Tenant ID och Client secret krävs när metoden är aktiverad.");
  }
  if (config.saml.enabled) {
    if (!/^https?:\/\//i.test(config.saml.entryPoint)) errors.push("SAML: IdP SSO-URL krävs (http/https).");
    if (!config.saml.idpCert) errors.push("SAML: IdP-certifikat krävs.");
  }
  if (!opts.allowNoMethods && !METHOD_IDS.some((m) => config[m].enabled)) {
    errors.push("Minst en inloggningsmetod måste vara aktiverad.");
  }
  return { config, errors };
}
