export const CATEGORIES = {
  PERSON: "Personnamn",
  PLATS: "Plats",
  ORGANISATION: "Organisation",
  PERSONNUMMER: "Personnummer",
  SAMORDNINGSNUMMER: "Samordningsnummer",
  TELEFON: "Telefonnummer",
  EPOST: "E-postadress",
  ADRESS: "Gatuadress",
  POSTNUMMER: "Postnummer och ort",
  KONTO: "Bank-/kontonummer",
  IBAN: "IBAN",
  REGNR: "Registreringsnummer",
  IP: "IP-adress",
  DIARIENUMMER: "Diarie-/ärendenummer",
  KANSLIG: "Känslig uppgift (hälsa, social m.m.)",
  EGEN_TERM: "Egen sökterm",
  MANUELL: "Manuell markering",
} as const;

export type Category = keyof typeof CATEGORIES;

/** Kategorier som motorn kan föreslå (MANUELL sätts bara av användaren). */
export const DETECTABLE: Category[] = (Object.keys(CATEGORIES) as Category[]).filter((c) => c !== "MANUELL");

export const DEFAULT_GROUNDS: Record<string, string> = {
  PERSON: "GDPR",
  PLATS: "GDPR",
  ORGANISATION: "OSL 31:16",
  PERSONNUMMER: "GDPR",
  SAMORDNINGSNUMMER: "GDPR",
  TELEFON: "GDPR",
  EPOST: "GDPR",
  ADRESS: "GDPR",
  POSTNUMMER: "GDPR",
  KONTO: "GDPR",
  IBAN: "GDPR",
  REGNR: "GDPR",
  IP: "GDPR",
  DIARIENUMMER: "GDPR",
  KANSLIG: "OSL 21:1",
  EGEN_TERM: "GDPR",
  MANUELL: "GDPR",
};

export function categoryLabel(c: string): string {
  return (CATEGORIES as Record<string, string>)[c] ?? c;
}
