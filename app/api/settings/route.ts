import { clientIp, logAudit } from "@/lib/audit";
import { errorResponse, HttpError, requireUserId } from "@/lib/auth";
import { query } from "@/lib/db";
import { validatePatterns } from "@/lib/engine";
import { getSettings, sanitizeSettings, saveSettings } from "@/lib/settings";

export async function GET() {
  try {
    const userId = await requireUserId();
    const [settings, legalGrounds] = await Promise.all([
      getSettings(userId),
      query<{ code: string; title: string }>("SELECT code, title FROM legal_grounds ORDER BY code"),
    ]);
    return Response.json({ settings, legalGrounds });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await requireUserId();
    const settings = sanitizeSettings(await request.json());
    const invalid = await validatePatterns([
      ...settings.custom_terms,
      ...settings.exclude_terms,
      ...settings.sensitive_terms.map((t) => t.term),
    ]);
    if (invalid?.length) {
      throw new HttpError(400, invalid.map((e) => `Ogiltigt mönster ${e.term}: ${e.error}`).join("\n"));
    }
    await saveSettings(userId, settings);
    await logAudit(
      userId, null, "settings_changed",
      { categories: settings.categories, min_score: settings.min_score, custom_terms: settings.custom_terms.length, exclude_terms: settings.exclude_terms.length },
      clientIp(request),
    );
    return Response.json({ settings });
  } catch (err) {
    return errorResponse(err);
  }
}
