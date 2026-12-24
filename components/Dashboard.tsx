"use client";

import {
  Box, Button, Chip, IconButton, LinearProgress, Paper, Stack, Table, TableBody, TableCell,
  TableHead, TableRow, Tooltip, Typography,
} from "@mui/material";
import DeleteOutlined from "@mui/icons-material/DeleteOutlined";
import Download from "@mui/icons-material/Download";
import UploadFile from "@mui/icons-material/UploadFile";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useFeedback } from "./Feedback";

type Doc = {
  id: string;
  filename: string;
  status: "analyzing" | "review" | "redacted" | "failed";
  page_count: number;
  created_at: string;
  redacted_at: string | null;
  expires_at: string | null;
};

const STATUS: Record<Doc["status"], { label: string; color: "default" | "warning" | "success" | "error" }> = {
  analyzing: { label: "Analyseras", color: "default" },
  review: { label: "Granskas", color: "warning" },
  redacted: { label: "Maskerat", color: "success" },
  failed: { label: "Fel", color: "error" },
};

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" }) : "–");
const ACCEPT = ".pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword";

export default function Dashboard() {
  const router = useRouter();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const { notify, confirm } = useFeedback();
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch("/api/documents", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ documents: Doc[] }>) : { documents: [] }))
      .then((body) => alive && setDocs(body.documents))
      .catch(() => alive && setDocs([]));
    return () => {
      alive = false;
    };
  }, [reload]);

  // Med cacheComponents döljs sidan med <Activity> i stället för att avmonteras, och state
  // finns kvar när användaren navigerar tillbaka. Återställ uppladdningsläget när sidan döljs.
  useEffect(() => {
    return () => {
      setUploading(false);
    };
  }, []);

  async function upload(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/documents", { method: "POST", body: form });
      const body = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !body.id) throw new Error(body.error ?? "Uppladdningen misslyckades");
      router.push(`/documents/${body.id}`);
    } catch (e) {
      notify((e as Error).message, "error");
      setUploading(false);
    }
  }

  async function remove(doc: Doc) {
    const ok = await confirm({
      title: "Ta bort dokument?",
      message: `"${doc.filename}" tas bort permanent${doc.status === "redacted" ? ", inklusive den maskerade PDF:en" : ""}.`,
      confirmText: "Ta bort",
      tone: "danger",
    });
    if (!ok) return;
    const res = await fetch(`/api/documents/${doc.id}`, { method: "DELETE" });
    notify(res.ok ? "Dokumentet togs bort" : "Dokumentet kunde inte tas bort", res.ok ? "success" : "error");
    setReload((n) => n + 1);
  }

  return (
    <Stack spacing={4}>
      <Paper
        variant="outlined"
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files[0];
          if (f) void upload(f);
        }}
        sx={{
          p: 5, textAlign: "center", borderStyle: "dashed", borderWidth: 2,
          borderColor: dragOver ? "primary.main" : "divider", bgcolor: dragOver ? "action.hover" : "background.paper",
        }}
      >
        <Stack spacing={2} sx={{ alignItems: "center" }}>
          <UploadFile sx={{ fontSize: 48, color: "primary.main" }} />
          <Typography variant="h6">Ladda upp dokument för maskering</Typography>
          <Typography color="text.secondary">Dra och släpp en PDF eller ett Word-dokument (DOCX/DOC), max 50 MB.</Typography>
          <Button variant="contained" disabled={uploading} onClick={() => inputRef.current?.click()}>
            Välj fil
          </Button>
          <input
            ref={inputRef}
            type="file"
            hidden
            accept={ACCEPT}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
        </Stack>
        {uploading && (
          <Box sx={{ mt: 3 }}>
            <LinearProgress />
            <Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">
              Dokumentet konverteras och analyseras…
            </Typography>
          </Box>
        )}
      </Paper>

      <Box>
        <Typography variant="h6" sx={{ mb: 1 }}>Mina dokument</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Endast det maskerade dokumentet sparas. Det kan hämtas fram till utgångsdatumet och raderas sedan automatiskt.
        </Typography>
        <Paper variant="outlined">
          {!docs ? (
            <LinearProgress />
          ) : docs.length === 0 ? (
            <Typography sx={{ p: 3 }} color="text.secondary">Inga dokument ännu.</Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Dokument</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Uppladdat</TableCell>
                  <TableCell>Maskerat</TableCell>
                  <TableCell>Raderas</TableCell>
                  <TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {docs.map((d) => (
                  <TableRow key={d.id} hover>
                    <TableCell>
                      {d.status === "review" ? <Link href={`/documents/${d.id}`}>{d.filename}</Link> : d.filename}
                    </TableCell>
                    <TableCell><Chip size="small" label={STATUS[d.status].label} color={STATUS[d.status].color} /></TableCell>
                    <TableCell>{fmt(d.created_at)}</TableCell>
                    <TableCell>{fmt(d.redacted_at)}</TableCell>
                    <TableCell>{fmt(d.expires_at)}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                      {d.status === "review" && (
                        <Button size="small" component={Link} href={`/documents/${d.id}`}>Fortsätt granska</Button>
                      )}
                      {d.status === "redacted" && (
                        <Tooltip title="Hämta maskerad PDF">
                          <IconButton component="a" href={`/api/documents/${d.id}/download`}><Download /></IconButton>
                        </Tooltip>
                      )}
                      <Tooltip title="Ta bort">
                        <IconButton onClick={() => void remove(d)}><DeleteOutlined /></IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Paper>
      </Box>
    </Stack>
  );
}
