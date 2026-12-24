"use client";

import {
  Alert, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, MenuItem, Paper, Stack,
  Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { useFeedback } from "@/components/Feedback";

type User = {
  id: number;
  provider: "entra" | "saml" | "local" | "dev";
  username: string | null;
  email: string | null;
  name: string | null;
  role: "admin" | "user";
  disabled: number;
  created_at: string;
  last_login_at: string | null;
};

const PROVIDER: Record<User["provider"], string> = { entra: "Entra ID", saml: "SAML", local: "Lokalt", dev: "Dev" };
const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" }) : "–");

export default function UsersAdmin() {
  const { data: session } = useSession();
  const { notify, confirm } = useFeedback();
  const [users, setUsers] = useState<User[] | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pwUser, setPwUser] = useState<User | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/users", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ users?: User[]; error?: string }>)
      .then((b) => alive && (b.users ? setUsers(b.users) : setError(b.error ?? "Användarna kunde inte läsas")))
      .catch(() => alive && setError("Användarna kunde inte läsas"));
    return () => {
      alive = false;
    };
  }, [reload]);

  async function update(u: User, body: Record<string, unknown>, success = "Ändringen sparades") {
    const r = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const b = (await r.json()) as { error?: string };
    notify(r.ok ? success : (b.error ?? "Ändringen kunde inte sparas"), r.ok ? "success" : "error");
    setReload((n) => n + 1);
    return r.ok;
  }

  async function setDisabled(u: User, disabled: boolean) {
    const who = u.name ?? u.username ?? u.email ?? "användaren";
    if (disabled) {
      const ok = await confirm({
        title: "Inaktivera konto?",
        message: `${who} kommer inte längre kunna logga in. Kontot kan aktiveras igen senare.`,
        confirmText: "Inaktivera",
        tone: "danger",
      });
      if (!ok) return;
    }
    await update(u, { disabled }, disabled ? `${who} inaktiverades` : `${who} aktiverades`);
  }

  if (!users) return error ? <Alert severity="error">{error}</Alert> : <LinearProgress />;

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Typography color="text.secondary" sx={{ flex: 1 }}>
          Roller för Entra- och SAML-konton styrs av identitetsleverantören och uppdateras vid varje inloggning.
          Lokala konton administreras här.
        </Typography>
        <Button variant="contained" onClick={() => setCreateOpen(true)}>Nytt lokalt konto</Button>
      </Stack>
      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Namn</TableCell>
              <TableCell>Användarnamn / e-post</TableCell>
              <TableCell>Källa</TableCell>
              <TableCell>Roll</TableCell>
              <TableCell>Senast inloggad</TableCell>
              <TableCell>Aktiv</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {users.map((u) => {
              const self = u.id === session?.user?.id;
              return (
                <TableRow key={u.id} hover>
                  <TableCell>{u.name ?? "–"} {self && <Chip size="small" label="du" sx={{ ml: 1 }} />}</TableCell>
                  <TableCell>{u.username ?? u.email ?? "–"}</TableCell>
                  <TableCell>{PROVIDER[u.provider]}</TableCell>
                  <TableCell>
                    {u.provider === "local" && !self ? (
                      <TextField select size="small" value={u.role} onChange={(e) => void update(u, { role: e.target.value }, "Rollen uppdaterades")}>
                        <MenuItem value="user">User</MenuItem>
                        <MenuItem value="admin">Admin</MenuItem>
                      </TextField>
                    ) : (
                      <Chip size="small" label={u.role === "admin" ? "Admin" : "User"} color={u.role === "admin" ? "primary" : "default"} />
                    )}
                  </TableCell>
                  <TableCell>{fmt(u.last_login_at)}</TableCell>
                  <TableCell>
                    <Tooltip title={self ? "Du kan inte inaktivera dig själv" : u.disabled ? "Aktivera" : "Inaktivera"}>
                      <span>
                        <Switch checked={!u.disabled} disabled={self} onChange={(e) => void setDisabled(u, !e.target.checked)} />
                      </span>
                    </Tooltip>
                  </TableCell>
                  <TableCell align="right">
                    {u.provider === "local" && <Button size="small" onClick={() => setPwUser(u)}>Byt lösenord</Button>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Paper>

      <CreateUserDialog open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => setReload((n) => n + 1)} />
      <PasswordDialog user={pwUser} onClose={() => setPwUser(null)} onSave={(pw) => (pwUser ? update(pwUser, { password: pw }, "Lösenordet byttes") : Promise.resolve(false))} />
    </Stack>
  );
}

function CreateUserDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const empty = { username: "", password: "", name: "", email: "", role: "user" };
  const [form, setForm] = useState(empty);
  const { notify } = useFeedback();

  async function submit() {
    const r = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const b = (await r.json()) as { error?: string };
    if (!r.ok) return notify(b.error ?? "Kontot kunde inte skapas", "error");
    notify(`Kontot ${form.username} skapades`, "success");
    setForm(empty);
    onCreated();
    onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Nytt lokalt konto</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField size="small" label="Användarnamn" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          <TextField size="small" label="Namn" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField size="small" label="E-post" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <TextField size="small" type="password" label="Lösenord" value={form.password} autoComplete="new-password"
            helperText="Minst 12 tecken" onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <TextField size="small" select label="Roll" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <MenuItem value="user">User</MenuItem>
            <MenuItem value="admin">Admin</MenuItem>
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Avbryt</Button>
        <Button variant="contained" onClick={() => void submit()}>Skapa</Button>
      </DialogActions>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose, onSave }: { user: User | null; onClose: () => void; onSave: (pw: string) => Promise<boolean> }) {
  const [pw, setPw] = useState("");
  return (
    <Dialog open={Boolean(user)} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Byt lösenord för {user?.username}</DialogTitle>
      <DialogContent>
        <TextField sx={{ mt: 1 }} fullWidth size="small" type="password" label="Nytt lösenord" value={pw}
          autoComplete="new-password" helperText="Minst 12 tecken" onChange={(e) => setPw(e.target.value)} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Avbryt</Button>
        <Button variant="contained" onClick={() => void onSave(pw).then((ok) => ok && (setPw(""), onClose()))}>Spara</Button>
      </DialogActions>
    </Dialog>
  );
}
