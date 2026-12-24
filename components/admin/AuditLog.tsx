"use client";

import { Alert, LinearProgress, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from "@mui/material";
import { useEffect, useState } from "react";

type Entry = {
  id: number;
  created_at: string;
  action: string;
  document_id: string | null;
  details: unknown;
  ip: string | null;
  user_name: string | null;
  username: string | null;
  email: string | null;
  provider: string | null;
};

const ACTIONS: Record<string, string> = {
  login: "Inloggning",
  login_failed: "Misslyckad inloggning",
  document_uploaded: "Dokument uppladdat",
  items_changed: "Markeringar ändrade",
  document_redacted: "Dokument maskerat",
  document_downloaded: "Dokument hämtat",
  document_deleted: "Dokument borttaget",
  document_expired: "Dokument rensat (utgånget)",
  draft_purged: "Utkast rensat",
  settings_changed: "Användarinställningar ändrade",
  auth_config_changed: "Inloggningskonfiguration ändrad",
  branding_changed: "Varumärke ändrat",
  user_created: "Konto skapat",
  user_updated: "Konto ändrat",
};

const details = (d: unknown) => {
  const obj = typeof d === "string" ? (JSON.parse(d) as unknown) : d;
  return obj && typeof obj === "object" && Object.keys(obj).length ? JSON.stringify(obj) : "";
};

export default function AuditLog() {
  const [action, setAction] = useState("");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ limit: "300", ...(action ? { action } : {}) });
    fetch(`/api/admin/audit?${qs}`, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ entries?: Entry[]; error?: string }>)
      .then((b) => alive && (b.entries ? setEntries(b.entries) : setError(b.error ?? "Loggen kunde inte läsas")))
      .catch(() => alive && setError("Loggen kunde inte läsas"));
    return () => {
      alive = false;
    };
  }, [action]);

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
        <Typography color="text.secondary" sx={{ flex: 1 }}>De senaste 300 händelserna.</Typography>
        <TextField select size="small" label="Händelse" value={action} sx={{ minWidth: 260 }} onChange={(e) => setAction(e.target.value)}>
          <MenuItem value="">Alla</MenuItem>
          {Object.entries(ACTIONS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {!entries ? (
        <LinearProgress />
      ) : (
        <Paper variant="outlined" sx={{ overflow: "auto" }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Tid</TableCell>
                <TableCell>Vem</TableCell>
                <TableCell>Händelse</TableCell>
                <TableCell>Dokument</TableCell>
                <TableCell>Detaljer</TableCell>
                <TableCell>IP</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{new Date(e.created_at).toLocaleString("sv-SE")}</TableCell>
                  <TableCell>{e.user_name ?? e.username ?? e.email ?? "–"}</TableCell>
                  <TableCell>{ACTIONS[e.action] ?? e.action}</TableCell>
                  <TableCell sx={{ fontFamily: "monospace", fontSize: 12 }}>{e.document_id?.slice(0, 8) ?? ""}</TableCell>
                  <TableCell sx={{ fontFamily: "monospace", fontSize: 12, maxWidth: 420, wordBreak: "break-all" }}>{details(e.details)}</TableCell>
                  <TableCell>{e.ip ?? ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      )}
    </Stack>
  );
}
