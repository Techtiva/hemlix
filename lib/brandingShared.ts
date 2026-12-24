/** Admin-styrd branding: endast egen logga och favicon. Allt övrigt utseende styrs i theme.tsx. */
export type PublicBranding = { logoVersion: string | null; faviconVersion: string | null };

export const NO_CUSTOM_BRANDING: PublicBranding = { logoVersion: null, faviconVersion: null };

/** Standardikonen ligger på en egen statisk adress, så den kan aldrig förväxlas med en uppladdad bild i webbläsarens cache. */
export const DEFAULT_ICON_URL = "/brand/hemlix-icon.svg";

/** Uppladdade bilder adresseras alltid med sin version (cache-busting). */
export function logoUrl(b: PublicBranding): string {
  return b.logoVersion ? `/api/branding/logo?v=${b.logoVersion}` : DEFAULT_ICON_URL;
}

/** Egen favicon → egen logga → standardikonen. */
export function faviconUrl(b: PublicBranding): string {
  if (b.faviconVersion) return `/api/branding/favicon?v=${b.faviconVersion}`;
  if (b.logoVersion) return `/api/branding/logo?v=${b.logoVersion}`;
  return DEFAULT_ICON_URL;
}
