import { clientIp, logAudit } from "@/lib/audit";
import { devLoginEnabled, errorResponse, HttpError, requireAdmin } from "@/lib/auth";
import {
  baseUrl, getAuthConfig, maskConfig, METHOD_IDS, sanitizeAuthConfig, saveAuthConfig, samlSpEntityId,
} from "@/lib/authConfig";

function info(cfg: Awaited<ReturnType<typeof getAuthConfig>>) {
  const base = baseUrl();
  return {
    entraRedirectUri: `${base}/api/auth/callback/azure-ad`,
    samlEntityId: samlSpEntityId(cfg),
    samlAcsUrl: `${base}/api/saml/acs`,
    samlMetadataUrl: `${base}/api/saml/metadata`,
    devLoginEnabled,
    forceLocal: process.env.AUTH_FORCE_LOCAL === "true",
  };
}

export async function GET() {
  try {
    await requireAdmin();
    const cfg = await getAuthConfig(true);
    return Response.json({ config: maskConfig(cfg), info: info(cfg) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const admin = await requireAdmin();
    const current = await getAuthConfig(true);
    const { config, errors } = sanitizeAuthConfig(await request.json(), current, {
      // Dev-inloggning eller AUTH_FORCE_LOCAL räcker för att ingen ska låsas ute
      allowNoMethods: devLoginEnabled || process.env.AUTH_FORCE_LOCAL === "true",
    });
    if (errors.length) throw new HttpError(400, errors.join(" "));
    await saveAuthConfig(config, admin.id);
    await logAudit(
      admin.id, null, "auth_config_changed",
      Object.fromEntries(METHOD_IDS.map((m) => [m, { enabled: config[m].enabled, showOnLogin: config[m].showOnLogin }])),
      clientIp(request),
    );
    const fresh = await getAuthConfig(true);
    return Response.json({ config: maskConfig(fresh), info: info(fresh) });
  } catch (err) {
    return errorResponse(err);
  }
}
