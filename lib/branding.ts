import { readFile } from "node:fs/promises";
import path from "node:path";
import { execute, query, queryOne } from "./db";
import type { PublicBranding } from "./brandingShared";

const CACHE_MS = 15_000;
const cache = globalThis as unknown as { __branding?: { at: number; value: PublicBranding } };

export type AssetKind = "logo" | "favicon";
export const MAX_ASSET_BYTES = 1024 * 1024;

/** Versioner (tidsstämplar) för uppladdad logga/favicon – används för cache-busting i klienten. */
export async function getBranding(fresh = false): Promise<PublicBranding> {
  const hit = cache.__branding;
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const assets = await query<{ kind: AssetKind; updated_at: Date }>("SELECT kind, updated_at FROM branding_assets");
  const version = (k: AssetKind) => {
    const a = assets.find((x) => x.kind === k);
    return a ? String(new Date(a.updated_at).getTime()) : null;
  };
  const value: PublicBranding = { logoVersion: version("logo"), faviconVersion: version("favicon") };
  cache.__branding = { at: Date.now(), value };
  return value;
}

export function invalidateBranding() {
  cache.__branding = undefined;
}

// ---------- Logga och favicon ----------

const ALLOWED: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
};

/** Avgör bildtyp från innehållet (magiska bytes), inte från filnamn eller klientens MIME-typ. */
export function sniffImage(data: Uint8Array): string | null {
  const b = data;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return ALLOWED.png;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ALLOWED.jpeg;
  if (String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP")
    return ALLOWED.webp;
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return ALLOWED.ico;
  const head = new TextDecoder().decode(b.subarray(0, 2048)).replace(/^﻿/, "").trimStart();
  if ((head.startsWith("<?xml") || head.startsWith("<svg") || head.startsWith("<!--")) && /<svg[\s>]/i.test(head))
    return ALLOWED.svg;
  return null;
}

/** SVG kan innehålla skript – avvisa allt aktivt innehåll och externa referenser. */
export function svgProblem(data: Uint8Array): string | null {
  const text = new TextDecoder().decode(data);
  if (/<script|<foreignObject|<iframe|<embed|<object|<!ENTITY|javascript:|\son[a-z]+\s*=/i.test(text)) {
    return "SVG-filen innehåller skript eller annat aktivt innehåll och kan inte användas.";
  }
  if (/(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|data:text)/i.test(text)) {
    return "SVG-filen får inte referera till externa resurser.";
  }
  return null;
}

export async function saveAsset(kind: AssetKind, mime: string, data: Uint8Array): Promise<void> {
  await execute(
    `INSERT INTO branding_assets (kind, mime, data) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE mime = VALUES(mime), data = VALUES(data), updated_at = NOW()`,
    [kind, mime, Buffer.from(data)],
  );
  invalidateBranding();
}

export async function deleteAsset(kind: AssetKind): Promise<void> {
  await execute("DELETE FROM branding_assets WHERE kind = ?", [kind]);
  invalidateBranding();
}

export async function getAsset(kind: AssetKind): Promise<{ mime: string; data: Buffer; version: string } | null> {
  const row = await queryOne<{ mime: string; data: Buffer; updated_at: Date }>(
    "SELECT mime, data, updated_at FROM branding_assets WHERE kind = ?",
    [kind],
  );
  return row ? { mime: row.mime, data: row.data, version: String(new Date(row.updated_at).getTime()) } : null;
}

/**
 * Svar för logga/favicon. Bara en begäran med exakt rätt version (?v=) får cachas länge;
 * allt annat måste valideras om, så att en byten eller borttagen bild aldrig ligger kvar i webbläsaren.
 */
export async function assetResponse(request: Request, ...kinds: AssetKind[]): Promise<Response> {
  let asset: Awaited<ReturnType<typeof getAsset>> = null;
  for (const k of kinds) {
    asset = await getAsset(k).catch(() => null);
    if (asset) break;
  }
  const requested = new URL(request.url).searchParams.get("v");
  const body = asset ? asset.data : await defaultIconSvg();
  const mime = asset ? asset.mime : "image/svg+xml";
  const immutable = Boolean(asset && requested === asset.version);
  return new Response(new Uint8Array(body), { headers: imageHeaders(mime, immutable) });
}

let defaultIcon: Buffer | undefined;
export async function defaultIconSvg(): Promise<Buffer> {
  defaultIcon ??= await readFile(path.join(process.cwd(), "public", "brand", "hemlix-icon.svg"));
  return defaultIcon;
}

/** Svarshuvuden för bilder. CSP:n hindrar skript i SVG även om filen öppnas direkt. */
export function imageHeaders(mime: string, immutable = false): HeadersInit {
  return {
    "Content-Type": mime,
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
  };
}
