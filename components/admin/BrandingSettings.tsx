"use client";

import { Alert, Box, Button, LinearProgress, Paper, Stack, Typography } from "@mui/material";
import { useFeedback } from "@/components/Feedback";
import { useEffect, useRef, useState } from "react";
import { faviconUrl, logoUrl, type PublicBranding } from "@/lib/brandingShared";
import { useBranding } from "@/components/Providers";

type Kind = "logo" | "favicon";

function AssetUpload({ kind, title, help, custom, src, onDone }: {
  kind: Kind;
  title: string;
  help: string;
  custom: boolean;
  src: string;
  onDone: (b: PublicBranding | null, message: string, isError?: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function send(method: "POST" | "DELETE", file?: File) {
    setBusy(true);
    let body: FormData | undefined;
    if (file) {
      body = new FormData();
      body.append("file", file);
    }
    const r = await fetch(`/api/admin/branding/${kind}`, { method, body });
    const b = (await r.json()) as PublicBranding & { error?: string };
    setBusy(false);
    if (!r.ok) return onDone(null, b.error ?? "Åtgärden misslyckades", true);
    onDone(b, method === "POST" ? `${title} uppladdad` : `${title} återställd till standard`);
  }

  return (
    <Paper variant="outlined" sx={{ p: 3, flex: 1 }}>
      <Typography variant="h6">{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{help}</Typography>
      <Stack direction="row" spacing={3} sx={{ alignItems: "center" }}>
        <Box sx={{ width: 160, height: 96, display: "grid", placeItems: "center", bgcolor: "background.default", borderRadius: 1, border: 1, borderColor: "divider" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- förhandsvisning av uppladdad bild */}
          <img src={src} alt="" style={{ maxWidth: 140, maxHeight: kind === "favicon" ? 48 : 72 }} />
        </Box>
        <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
          <Button variant="contained" disabled={busy} onClick={() => input.current?.click()}>Ladda upp</Button>
          {custom ? (
            <Button color="error" disabled={busy} onClick={() => void send("DELETE")}>Återställ till standard</Button>
          ) : (
            <Typography variant="caption" color="text.secondary">Standard används</Typography>
          )}
        </Stack>
      </Stack>
      <input ref={input} type="file" hidden accept=".png,.jpg,.jpeg,.webp,.svg,.ico,image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void send("POST", f);
        }} />
    </Paper>
  );
}

export default function BrandingSettings() {
  const { refresh } = useBranding();
  const [state, setState] = useState<PublicBranding | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { notify } = useFeedback();

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/branding", { cache: "no-store" })
      .then((r) => r.json() as Promise<PublicBranding & { error?: string }>)
      .then((b) => alive && (b.error ? setError(b.error) : setState(b)))
      .catch(() => alive && setError("Varumärket kunde inte läsas"));
    return () => {
      alive = false;
    };
  }, []);

  if (!state) return error ? <Alert severity="error">{error}</Alert> : <LinearProgress />;

  const onDone = (b: PublicBranding | null, msg: string, isError?: boolean) => {
    if (isError) return notify(msg, "error");
    if (b) setState(b);
    notify(msg, "success");
    void refresh();
  };

  return (
    <Stack spacing={3}>
      <Typography color="text.secondary">
        Ladda upp organisationens egen logga och favicon. Färger, typsnitt och övrig grafisk profil styrs av
        utvecklare i <code>theme.tsx</code>.
      </Typography>
      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
        <AssetUpload kind="logo" title="Logga" custom={Boolean(state.logoVersion)} src={logoUrl(state)} onDone={onDone}
          help="PNG, SVG, WebP eller JPEG, max 1 MB. Visas i sidhuvudet och på inloggningssidan. En bild med transparent bakgrund och liggande format fungerar bäst." />
        <AssetUpload kind="favicon" title="Favicon" custom={Boolean(state.faviconVersion)} src={faviconUrl(state)} onDone={onDone}
          help="Kvadratisk bild (ICO, PNG eller SVG), max 1 MB. Om ingen favicon laddas upp används loggan." />
      </Stack>
      <Alert severity="info">Webbläsare cachar favicons hårt – en ny favicon kan kräva omladdning med Ctrl+F5.</Alert>
    </Stack>
  );
}
