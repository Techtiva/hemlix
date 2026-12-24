/**
 * Känsliga ord som föreslås som granskningsstöd (kategori KANSLIG).
 *
 * context: true  = tvetydigt ord – flaggas bara när meningen handlar om en person
 *                  (namn, personnummer, "hon/han/hen", "klienten", "barnet" ... eller ett annat känsligt ord).
 * context: false = entydigt ord – flaggas alltid.
 *
 * Ett ord matchar även böjningar och sammansättningar som börjar med det (beroende → beroendeproblem).
 * Skriv /mönster/ för ett reguljärt uttryck.
 */
export type SensitiveTerm = { term: string; context: boolean };

const strong = (...terms: string[]) => terms.map((term) => ({ term, context: false }));
const ambiguous = (...terms: string[]) => terms.map((term) => ({ term, context: true }));

export const DEFAULT_SENSITIVE_TERMS: SensitiveTerm[] = [
  ...strong(
    "diagnos", "psykiatri", "psykisk ohälsa", "depression", "missbruk", "narkotika", "LVU", "LVM", "LPT",
    "orosanmälan", "skyddad identitet", "skyddade personuppgifter", "sekretessmarkering", "hiv", "cancer",
    "sjukskrivning", "sjukskriven", "funktionsnedsättning", "adhd", "autism", "suicid", "självmord",
    "våld i nära relation", "familjehem", "ekonomiskt bistånd", "försörjningsstöd",
  ),
  ...ambiguous(
    "psykisk", "beroende", "alkohol", "ångest", "placering", "anmälan om brott", "misstänkt", "dömd", "fängelse",
  ),
];

const key = (t: SensitiveTerm) => `${t.term.toLocaleLowerCase("sv-SE")}|${t.context}`;

export function sameAsDefault(list: SensitiveTerm[]): boolean {
  if (list.length !== DEFAULT_SENSITIVE_TERMS.length) return false;
  const d = new Set(DEFAULT_SENSITIVE_TERMS.map(key));
  return list.every((t) => d.has(key(t)));
}

export function cleanSensitiveTerms(v: unknown): SensitiveTerm[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: SensitiveTerm[] = [];
  for (const raw of v) {
    const r = (raw ?? {}) as Partial<SensitiveTerm>;
    const term = String(r.term ?? "").trim().slice(0, 300);
    const lower = term.toLocaleLowerCase("sv-SE");
    if (!term || seen.has(lower)) continue;
    seen.add(lower);
    out.push({ term, context: Boolean(r.context) });
  }
  return out.slice(0, 500);
}
