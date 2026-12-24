/** Klient mot de interna tjänsterna redact-engine och Gotenberg. */
import { HttpError } from "./auth";

const ENGINE_URL = process.env.ENGINE_URL ?? "http://localhost:8000";
const GOTENBERG_URL = process.env.GOTENBERG_URL ?? "http://localhost:3001";

export type EngineWord = { id: string; text: string; bbox: [number, number, number, number] };
export type EnginePage = { index: number; width: number; height: number; words: EngineWord[] };
export type EngineSuggestion = {
  page: number;
  word_ids: string[];
  category: string;
  score: number;
  detector: string;
};
export type AnalyzeResult = {
  page_count: number;
  has_text_layer: boolean;
  ner_enabled: boolean;
  pages: EnginePage[];
  suggestions: EngineSuggestion[];
};
/** kind "word": ruta runt ett ord (klipps mot ord på intilliggande rader); "area": fri yta som användaren ritat. */
export type RedactBox = { page: number; x0: number; y0: number; x1: number; y1: number; kind: "word" | "area" };

function pdfBlob(data: Uint8Array): Blob {
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}

async function failure(res: Response, what: string): Promise<never> {
  let detail = "";
  try {
    const body = (await res.json()) as { detail?: string };
    detail = body.detail ?? "";
  } catch {
    /* ignore */
  }
  const status = res.status >= 400 && res.status < 500 ? 422 : 502;
  throw new HttpError(status, detail ? `${what}: ${detail}` : `${what} misslyckades (${res.status})`);
}

/** Konverterar DOC/DOCX till PDF via Gotenberg (LibreOffice). */
export async function convertToPdf(data: Uint8Array, filename: string): Promise<Uint8Array> {
  const form = new FormData();
  form.append("files", new Blob([data as Uint8Array<ArrayBuffer>]), filename);
  const res = await fetch(`${GOTENBERG_URL}/forms/libreoffice/convert`, { method: "POST", body: form });
  if (!res.ok) await failure(res, "Konvertering till PDF");
  return new Uint8Array(await res.arrayBuffer());
}

export async function normalizePdf(data: Uint8Array): Promise<Uint8Array> {
  const form = new FormData();
  form.append("file", pdfBlob(data), "document.pdf");
  const res = await fetch(`${ENGINE_URL}/normalize`, { method: "POST", body: form });
  if (!res.ok) await failure(res, "Förberedelse av PDF");
  return new Uint8Array(await res.arrayBuffer());
}

export async function analyzePdf(
  data: Uint8Array,
  settings: {
    categories: string[];
    min_score: number;
    custom_terms: string[];
    exclude_terms: string[];
    sensitive_terms: { term: string; context: boolean }[];
  },
): Promise<AnalyzeResult> {
  const form = new FormData();
  form.append("file", pdfBlob(data), "document.pdf");
  form.append("settings", JSON.stringify(settings));
  const res = await fetch(`${ENGINE_URL}/analyze`, { method: "POST", body: form });
  if (!res.ok) await failure(res, "Analys");
  return (await res.json()) as AnalyzeResult;
}

/** En term skriven som /mönster/ är ett reguljärt uttryck (Python-syntax, kontrolleras av redact-engine). */
export const isPattern = (t: string) => t.length > 2 && t.startsWith("/") && t.endsWith("/");

/**
 * Kontrollerar /mönster/ i söktermer och undantag. Returnerar null om motorn inte kan nås –
 * då sparas ändå (motorn hoppar själv över ogiltiga mönster vid analys).
 */
export async function validatePatterns(terms: string[]): Promise<{ term: string; error: string }[] | null> {
  const list = terms.filter(isPattern);
  if (!list.length) return [];
  try {
    const res = await fetch(`${ENGINE_URL}/validate-patterns`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ terms: list }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { errors: { term: string; error: string }[] }).errors;
  } catch {
    return null;
  }
}

export async function redactPdf(data: Uint8Array, boxes: RedactBox[]): Promise<Uint8Array> {
  const form = new FormData();
  form.append("file", pdfBlob(data), "document.pdf");
  form.append("boxes", JSON.stringify(boxes));
  const res = await fetch(`${ENGINE_URL}/redact`, { method: "POST", body: form });
  if (!res.ok) await failure(res, "Maskering");
  return new Uint8Array(await res.arrayBuffer());
}
