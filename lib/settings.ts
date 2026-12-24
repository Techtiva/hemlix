import { DEFAULT_GROUNDS, DETECTABLE } from "./categories";
import { execute, queryOne } from "./db";
import { cleanSensitiveTerms, DEFAULT_SENSITIVE_TERMS, sameAsDefault, type SensitiveTerm } from "./sensitiveTerms";

export type UserSettings = {
  categories: string[];
  min_score: number;
  custom_terms: string[];
  /** Ord/fraser som aldrig ska föreslås (t.ex. den egna organisationens namn). */
  exclude_terms: string[];
  /** Känsliga ord som granskningsstöd; context = flagga bara när meningen handlar om en person. */
  sensitive_terms: SensitiveTerm[];
  default_grounds: Record<string, string>;
};

export const DEFAULT_SETTINGS: UserSettings = {
  categories: [...DETECTABLE],
  min_score: 0.6,
  custom_terms: [],
  exclude_terms: [],
  sensitive_terms: DEFAULT_SENSITIVE_TERMS,
  default_grounds: { ...DEFAULT_GROUNDS },
};

function parse<T>(v: unknown, fallback: T): T {
  if (v == null) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
}

export async function getSettings(userId: number): Promise<UserSettings> {
  const row = await queryOne<{
    categories: unknown;
    min_score: string | number;
    custom_terms: unknown;
    exclude_terms: unknown;
    sensitive_terms: unknown;
    default_grounds: unknown;
  }>("SELECT categories, min_score, custom_terms, exclude_terms, sensitive_terms, default_grounds FROM user_settings WHERE user_id = ?", [userId]);
  if (!row) return structuredClone(DEFAULT_SETTINGS);
  return {
    categories: parse(row.categories, DEFAULT_SETTINGS.categories),
    min_score: Number(row.min_score),
    custom_terms: parse(row.custom_terms, []),
    exclude_terms: parse(row.exclude_terms, []),
    sensitive_terms: row.sensitive_terms == null
      ? structuredClone(DEFAULT_SENSITIVE_TERMS)
      : cleanSensitiveTerms(parse(row.sensitive_terms, [])),
    default_grounds: { ...DEFAULT_GROUNDS, ...parse<Record<string, string>>(row.default_grounds, {}) },
  };
}

export async function saveSettings(userId: number, s: UserSettings): Promise<void> {
  await execute(
    `INSERT INTO user_settings (user_id, categories, min_score, custom_terms, exclude_terms, sensitive_terms, default_grounds)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE categories = VALUES(categories), min_score = VALUES(min_score),
       custom_terms = VALUES(custom_terms), exclude_terms = VALUES(exclude_terms),
       sensitive_terms = VALUES(sensitive_terms), default_grounds = VALUES(default_grounds)`,
    [
      userId,
      JSON.stringify(s.categories),
      s.min_score,
      JSON.stringify(s.custom_terms),
      JSON.stringify(s.exclude_terms),
      sameAsDefault(s.sensitive_terms) ? null : JSON.stringify(s.sensitive_terms),
      JSON.stringify(s.default_grounds),
    ],
  );
}

export function sanitizeSettings(input: unknown): UserSettings {
  const i = (input ?? {}) as Partial<UserSettings>;
  const cats = Array.isArray(i.categories) ? i.categories.filter((c) => DETECTABLE.includes(c as never)) : [];
  const score = Number(i.min_score);
  const cleanList = (v: unknown) =>
    Array.isArray(v) ? v.map((t) => String(t).trim()).filter(Boolean).slice(0, 500) : [];
  const terms = cleanList(i.custom_terms);
  const grounds: Record<string, string> = { ...DEFAULT_GROUNDS };
  if (i.default_grounds && typeof i.default_grounds === "object") {
    for (const [k, v] of Object.entries(i.default_grounds)) if (k in grounds && v) grounds[k] = String(v);
  }
  return {
    categories: cats,
    min_score: Number.isFinite(score) ? Math.min(1, Math.max(0, score)) : 0.6,
    custom_terms: terms,
    exclude_terms: cleanList(i.exclude_terms),
    sensitive_terms: Array.isArray(i.sensitive_terms) ? cleanSensitiveTerms(i.sensitive_terms) : structuredClone(DEFAULT_SENSITIVE_TERMS),
    default_grounds: grounds,
  };
}
