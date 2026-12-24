"use client";

import { CssBaseline, ThemeProvider } from "@mui/material";
import { SessionProvider } from "next-auth/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { faviconUrl, NO_CUSTOM_BRANDING, type PublicBranding } from "@/lib/brandingShared";
import { appTheme } from "@/theme";
import FeedbackProvider from "./Feedback";

/** loaded = false tills versionerna hämtats, så att ingen logga visas innan vi vet vilken som gäller. */
type Ctx = { branding: PublicBranding; loaded: boolean; refresh: () => Promise<void> };
const BrandingContext = createContext<Ctx>({ branding: NO_CUSTOM_BRANDING, loaded: false, refresh: async () => {} });

/** Admin-uppladdad logga/favicon. Övrigt utseende kommer från theme.tsx. */
export const useBranding = () => useContext(BrandingContext);

async function fetchBranding(): Promise<PublicBranding | null> {
  try {
    const res = await fetch("/api/branding", { cache: "no-store" });
    return res.ok ? ((await res.json()) as PublicBranding) : null;
  } catch {
    return null;
  }
}

export default function Providers({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<PublicBranding>(NO_CUSTOM_BRANDING);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchBranding().then((b) => {
      if (!alive) return;
      if (b) setBranding(b);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Byt favicon i fliken direkt när den laddas upp eller återställs
  useEffect(() => {
    if (!loaded) return;
    const href = faviconUrl(branding);
    document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]').forEach((l) => {
      l.href = href;
    });
  }, [branding, loaded]);

  const refresh = useCallback(async () => {
    const b = await fetchBranding();
    if (b) setBranding(b);
  }, []);

  const ctx = useMemo(() => ({ branding, loaded, refresh }), [branding, loaded, refresh]);

  return (
    <SessionProvider>
      <BrandingContext.Provider value={ctx}>
        <ThemeProvider theme={appTheme}>
          <CssBaseline />
          <FeedbackProvider>{children}</FeedbackProvider>
        </ThemeProvider>
      </BrandingContext.Provider>
    </SessionProvider>
  );
}
