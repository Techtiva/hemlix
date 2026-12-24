"use client";

import {
  Alert, Box, Button, Chip, FormControlLabel, LinearProgress, Paper, Stack, Switch, TextField, Typography,
} from "@mui/material";
import { useFeedback } from "@/components/Feedback";
import { useEffect, useState, type ReactNode } from "react";

type Base = { enabled: boolean; showOnLogin: boolean; label: string };
type Config = {
  entra: Base & {
    clientId: string; tenantId: string; clientSecret: string; hasClientSecret: boolean;
    adminRole: string; userRole: string; requireRole: boolean;
  };
  saml: Base & {
    entryPoint: string; idpIssuer: string; idpCert: string; spEntityId: string; roleAttribute: string;
    adminRoleValue: string; userRoleValue: string; requireRole: boolean; emailAttribute: string; nameAttribute: string;
  };
  local: Base;
};
type Info = {
  entraRedirectUri: string; samlEntityId: string; samlAcsUrl: string; samlMetadataUrl: string;
  devLoginEnabled: boolean; forceLocal: boolean;
};

function Section({ title, desc, method, cfg, set, children }: {
  title: string; desc: string; method: keyof Config; cfg: Config; set: (c: Config) => void; children?: ReactNode;
}) {
  const m = cfg[method];
  const upd = (patch: Partial<Base>) => set({ ...cfg, [method]: { ...m, ...patch } });
  return (
    <Paper variant="outlined" sx={{ p: 3 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: "center", mb: 1, flexWrap: "wrap" }}>
        <Typography variant="h6" sx={{ mr: "auto" }}>{title}</Typography>
        <FormControlLabel control={<Switch checked={m.enabled} onChange={(e) => upd({ enabled: e.target.checked })} />} label="Aktiverad" />
        <FormControlLabel
          control={<Switch checked={m.showOnLogin} disabled={!m.enabled} onChange={(e) => upd({ showOnLogin: e.target.checked })} />}
          label="Visa på inloggningssidan"
        />
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{desc}</Typography>
      <Stack spacing={2}>
        <TextField size="small" label="Knapptext på inloggningssidan" value={m.label} onChange={(e) => upd({ label: e.target.value })} />
        {children}
      </Stack>
    </Paper>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <TextField size="small" label={label} value={value} slotProps={{ input: { readOnly: true } }}
      onFocus={(e) => e.target.select()} helperText="Registrera detta värde hos identitetsleverantören" />
  );
}

export default function AuthSettings() {
  const { notify } = useFeedback();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/auth-config", { cache: "no-store" })
      .then(async (r) => {
        const b = (await r.json()) as { config?: Config; info?: Info; error?: string };
        if (!alive) return;
        if (!r.ok || !b.config) return setError(b.error ?? "Konfigurationen kunde inte läsas");
        setCfg(b.config);
        setInfo(b.info!);
      })
      .catch(() => alive && setError("Konfigurationen kunde inte läsas"));
    return () => {
      alive = false;
    };
  }, []);

  if (!cfg || !info) return error ? <Alert severity="error">{error}</Alert> : <LinearProgress />;

  const e = cfg.entra;
  const s = cfg.saml;
  const setE = (p: Partial<Config["entra"]>) => setCfg({ ...cfg, entra: { ...e, ...p } });
  const setS = (p: Partial<Config["saml"]>) => setCfg({ ...cfg, saml: { ...s, ...p } });
  const noneVisible = !(["entra", "saml", "local"] as const).some((m) => cfg[m].enabled && cfg[m].showOnLogin);

  async function save() {
    setSaving(true);
    try {
      const r = await fetch("/api/admin/auth-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      });
      const b = (await r.json()) as { config?: Config; info?: Info; error?: string };
      if (!r.ok || !b.config) throw new Error(b.error ?? "Konfigurationen kunde inte sparas");
      setCfg(b.config);
      setInfo(b.info!);
      notify("Inloggningsinställningarna sparades", "success");
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack spacing={3}>
      <Typography color="text.secondary">
        Välj vilka inloggningsmetoder som ska vara aktiva och vilka som visas på inloggningssidan. En aktiverad men dold metod
        nås via <code>/login?method=entra</code>, <code>saml</code> eller <code>local</code> (eller <code>all</code>).
        Roller: användare med rollen Admin får tillgång till administrationen, övriga får rollen User.
      </Typography>
      {info.devLoginEnabled && <Alert severity="warning">Dev-inloggning är aktiv via DEV_LOGIN_ENABLED och visas alltid.</Alert>}
      {info.forceLocal && <Alert severity="info">AUTH_FORCE_LOCAL=true – lokal inloggning är tvingad aktiv (nödläge).</Alert>}

      <Section title="Microsoft Entra ID" method="entra" cfg={cfg} set={setCfg}
        desc="OpenID Connect mot Entra ID. Rollen läses från app-rollerna (claim &quot;roles&quot;) i appregistreringen.">
        <ReadOnly label="Redirect-URI" value={info.entraRedirectUri} />
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField size="small" fullWidth label="Tenant ID" value={e.tenantId} onChange={(ev) => setE({ tenantId: ev.target.value })} />
          <TextField size="small" fullWidth label="Client ID" value={e.clientId} onChange={(ev) => setE({ clientId: ev.target.value })} />
        </Stack>
        <TextField size="small" type="password" label="Client secret" value={e.clientSecret}
          onChange={(ev) => setE({ clientSecret: ev.target.value })} autoComplete="new-password"
          helperText={e.hasClientSecret ? "Ett värde är sparat (krypterat). Lämna tomt för att behålla det." : "Inget värde sparat."} />
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField size="small" fullWidth label="App-roll för Admin (Value)" value={e.adminRole} onChange={(ev) => setE({ adminRole: ev.target.value })} />
          <TextField size="small" fullWidth label="App-roll för User (Value)" value={e.userRole} onChange={(ev) => setE({ userRole: ev.target.value })} />
        </Stack>
        <FormControlLabel control={<Switch checked={e.requireRole} onChange={(ev) => setE({ requireRole: ev.target.checked })} />}
          label="Kräv att användaren har en av rollerna (annars nekas inloggning)" />
      </Section>

      <Section title="SAML 2.0" method="saml" cfg={cfg} set={setCfg}
        desc="SAML 2.0 mot valfri IdP (t.ex. Entra ID Enterprise App, ADFS, Shibboleth). Assertions måste vara signerade.">
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <Box sx={{ flex: 1 }}><ReadOnly label="SP Entity ID / Identifier" value={info.samlEntityId} /></Box>
          <Box sx={{ flex: 1 }}><ReadOnly label="ACS-URL / Reply URL" value={info.samlAcsUrl} /></Box>
        </Stack>
        <Typography variant="body2">
          SP-metadata: <Chip size="small" component="a" clickable href={info.samlMetadataUrl} target="_blank" label={info.samlMetadataUrl} />
        </Typography>
        <TextField size="small" label="IdP SSO-URL (Login URL)" value={s.entryPoint} onChange={(ev) => setS({ entryPoint: ev.target.value })} />
        <TextField size="small" label="IdP Entity ID / Issuer (rekommenderas)" value={s.idpIssuer} onChange={(ev) => setS({ idpIssuer: ev.target.value })} />
        <TextField size="small" multiline minRows={4} label="IdP signeringscertifikat (PEM eller base64)" value={s.idpCert}
          onChange={(ev) => setS({ idpCert: ev.target.value })} slotProps={{ htmlInput: { style: { fontFamily: "monospace", fontSize: 12 } } }} />
        <TextField size="small" label="Eget SP Entity ID (valfritt)" value={s.spEntityId} onChange={(ev) => setS({ spEntityId: ev.target.value })}
          helperText="Lämna tomt för standardvärdet ovan" />
        <TextField size="small" label="Attribut för roll" value={s.roleAttribute} onChange={(ev) => setS({ roleAttribute: ev.target.value })} />
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField size="small" fullWidth label="Rollvärde för Admin" value={s.adminRoleValue} onChange={(ev) => setS({ adminRoleValue: ev.target.value })} />
          <TextField size="small" fullWidth label="Rollvärde för User" value={s.userRoleValue} onChange={(ev) => setS({ userRoleValue: ev.target.value })} />
        </Stack>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
          <TextField size="small" fullWidth label="Attribut för e-post" value={s.emailAttribute} onChange={(ev) => setS({ emailAttribute: ev.target.value })} />
          <TextField size="small" fullWidth label="Attribut för namn" value={s.nameAttribute} onChange={(ev) => setS({ nameAttribute: ev.target.value })} />
        </Stack>
        <FormControlLabel control={<Switch checked={s.requireRole} onChange={(ev) => setS({ requireRole: ev.target.checked })} />}
          label="Kräv att användaren har en av rollerna (annars nekas inloggning)" />
      </Section>

      <Section title="Användarnamn och lösenord" method="local" cfg={cfg} set={setCfg}
        desc="Lokala konton som skapas under fliken Användare. Rollen sätts av administratören. Kontot spärras i 15 minuter efter 5 felaktiga försök." />

      {noneVisible && (
        <Alert severity="warning">
          Ingen metod visas på inloggningssidan. Användare måste då använda en direktlänk, t.ex. /login?method=all.
        </Alert>
      )}
      <Box>
        <Button variant="contained" disabled={saving} onClick={() => void save()}>Spara inloggningsinställningar</Button>
      </Box>
    </Stack>
  );
}
