"use client";

import { Alert, Box, Button, Divider, LinearProgress, Paper, Stack, TextField, Typography } from "@mui/material";
import { signIn } from "next-auth/react";
import BrandLogo from "@/components/BrandLogo";
import SourceLink from "@/components/SourceLink";
import { useFeedback } from "@/components/Feedback";
import { brand, layout } from "@/theme";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";

type Method = { id: "entra" | "saml" | "local" | "dev"; providerId: string; label: string; visible: boolean };

const ERRORS: Record<string, string> = {
  AccessDenied: "Ditt konto har inte behörighet till tjänsten.",
  NoRole: "Ditt konto saknar en roll i tjänsten. Kontakta en administratör.",
  AccountDisabled: "Kontot är inaktiverat.",
  AccountLocked: "För många misslyckade försök. Försök igen om 15 minuter.",
  CredentialsSignin: "Fel användarnamn eller lösenord.",
  SamlInvalid: "SAML-inloggningen kunde inte verifieras.",
  SamlDisabled: "SAML-inloggning är inte aktiverad.",
};

function CredentialsForm({ providerId, label, defaultUser = "", hint }: { providerId: string; label: string; defaultUser?: string; hint?: string }) {
  const params = useSearchParams();
  const [username, setUsername] = useState(defaultUser);
  const [password, setPassword] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void signIn(providerId, { username, password, callbackUrl: params.get("callbackUrl") || "/" });
  };
  return (
    <Stack component="form" spacing={2} onSubmit={submit}>
      <TextField label="Användarnamn" value={username} onChange={(e) => setUsername(e.target.value)} size="small" autoComplete="username" required />
      <TextField label="Lösenord" type="password" value={password} onChange={(e) => setPassword(e.target.value)} size="small"
        autoComplete="current-password" helperText={hint} required />
      <Button type="submit" variant="outlined">{label}</Button>
    </Stack>
  );
}

export default function LoginCard() {
  const params = useSearchParams();
  const callbackUrl = params.get("callbackUrl") || "/";
  const error = params.get("error");
  const requested = params.get("method"); // visar en dold metod, t.ex. /login?method=local
  const [methods, setMethods] = useState<Method[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const { notify } = useFeedback();
  const shownError = useRef<string | null>(null);

  // Fel från next-auth (?error=...) visas som snackbar, en gång per felkod
  useEffect(() => {
    if (!error || shownError.current === error) return;
    shownError.current = error;
    notify(ERRORS[error] ?? "Inloggningen misslyckades.", "error");
  }, [error, notify]);

  useEffect(() => {
    let alive = true;
    fetch("/api/login-options", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ methods: Method[] }>)
      .then((b) => alive && setMethods(b.methods))
      .catch(() => alive && (setLoadError(true), setMethods([])));
    return () => {
      alive = false;
    };
  }, []);

  const shown = (methods ?? []).filter((m) => m.visible || m.id === requested || requested === "all");

  const render = (m: Method) => {
    switch (m.id) {
      case "entra":
        return (
          <Button variant="contained" size="large" onClick={() => signIn("azure-ad", { callbackUrl })}>
            {m.label}
          </Button>
        );
      case "saml":
        return (
          <Button variant="contained" size="large" href={`/api/saml/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}>
            {m.label}
          </Button>
        );
      case "local":
        return <CredentialsForm providerId="local" label={m.label} />;
      case "dev":
        return (
          <>
            <Alert severity="warning">Dev-inloggning är aktiv. Använd endast i utvecklings- och testmiljö.</Alert>
            <CredentialsForm providerId="dev-login" label={m.label} defaultUser="dev"
              hint="Standard: dev / dev (DEV_LOGIN_USER / DEV_LOGIN_PASSWORD)" />
          </>
        );
    }
  };

  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", p: 2 }}>
      <Paper sx={{ p: 5, maxWidth: 440, width: "100%" }} elevation={2}>
        <Stack spacing={3}>
          <Box component="h1" sx={{ m: 0, color: "primary.main" }}>
            <BrandLogo height={layout.loginLogoHeight} showName />
          </Box>
          {brand.tagline && <Typography color="text.secondary">{brand.tagline}</Typography>}
          {methods === null && <LinearProgress />}
          {loadError && <Alert severity="error">Inloggningsalternativen kunde inte hämtas.</Alert>}
          {methods !== null && !loadError && shown.length === 0 && (
            <Alert severity="warning">Ingen inloggningsmetod är tillgänglig. Kontakta en administratör.</Alert>
          )}
          {shown.map((m, i) => (
            <Fragment key={m.id}>
              {i > 0 && <Divider>eller</Divider>}
              {render(m)}
            </Fragment>
          ))}
          <SourceLink />
        </Stack>
      </Paper>
    </Box>
  );
}
