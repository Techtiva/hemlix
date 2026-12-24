"use client";

import {
  Alert, Box, Button, Chip, Divider, FormControlLabel, Switch,
  IconButton, LinearProgress, List, ListItem, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup,
  Tooltip, Typography,
} from "@mui/material";
import Close from "@mui/icons-material/Close";
import CropFree from "@mui/icons-material/CropFree";
import Download from "@mui/icons-material/Download";
import TouchApp from "@mui/icons-material/TouchApp";
import Undo from "@mui/icons-material/Undo";
import ZoomIn from "@mui/icons-material/ZoomIn";
import ZoomOut from "@mui/icons-material/ZoomOut";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { CATEGORIES, categoryLabel } from "@/lib/categories";
import PdfPage from "./PdfPage";
import { useFeedback } from "./Feedback";
import { categoryColors, redactionStyle as rs } from "@/theme";

type Word = { id: string; text: string; bbox: [number, number, number, number] };
type Page = { index: number; width: number; height: number; words: Word[] };
type Decision = "suggested" | "accepted" | "rejected" | "added";
type Item = {
  id: number;
  page: number;
  x0: number; y0: number; x1: number; y1: number;
  word_ids: string[] | null;
  category: string;
  source: "auto" | "manual";
  score: number | null;
  decision: Decision;
  legal_ground: string | null;
};
type Ground = { code: string; title: string };
type DocInfo = {
  id: string;
  filename: string;
  status: "analyzing" | "review" | "redacted" | "failed";
  page_count: number;
  has_text_layer: number;
  expires_at: string | null;
};
type Payload = {
  document: DocInfo;
  pages: Page[] | null;
  items: Item[];
  legalGrounds: Ground[];
  defaultGrounds: Record<string, string>;
};
type Op =
  | { op: "set"; id: number; decision?: "accepted" | "rejected"; legal_ground?: string; category?: string }
  | { op: "add"; page: number; word_ids?: string[]; rect?: { x0: number; y0: number; x1: number; y1: number }; category: string; legal_ground?: string }
  | { op: "remove"; id: number };

const isActive = (i: Item) => i.decision !== "rejected";

const color = (c: string) => categoryColors[c] ?? categoryColors.MANUELL;

/** Normaliserar ett ord för jämförelse: gemener och utan omgivande skiljetecken ("T 1234-22," == "t 1234-22"). */
const norm = (t: string) => t.toLocaleLowerCase("sv-SE").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** Fler extra förekomster än så här kräver bekräftelse (skydd mot att t.ex. "och" markeras överallt). */
const CONFIRM_OCCURRENCES = 50;

export default function RedactionViewer() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Payload | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { notify, confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [scale, setScale] = useState(1.4);
  const [mode, setMode] = useState<"click" | "draw">("click");
  const [newCategory, setNewCategory] = useState("MANUELL");
  const [allOccurrences, setAllOccurrences] = useState(true);
  const [done, setDone] = useState(false);
  const lastClick = useRef<{ page: number; index: number } | null>(null);

  // Ladda dokumentdata och PDF
  useEffect(() => {
    let destroyed = false;
    let task: PDFDocumentLoadingTask | null = null;
    void (async () => {
      const res = await fetch(`/api/documents/${id}`, { cache: "no-store" });
      const body = (await res.json()) as Payload & { error?: string };
      if (!res.ok) return setLoadError(body.error ?? "Dokumentet kunde inte läsas");
      if (destroyed) return;
      setData(body);
      if (body.document.status !== "review") return;
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      task = pdfjs.getDocument({ url: `/api/documents/${id}/pdf`, withCredentials: true });
      const loaded = await task.promise;
      if (!destroyed) setPdf(loaded);
    })().catch((e: unknown) => setLoadError((e as Error).message));
    return () => {
      destroyed = true;
      void task?.destroy();
    };
  }, [id]);

  const wordsById = useMemo(() => {
    const m = new Map<string, Word>();
    data?.pages?.forEach((p) => p.words.forEach((w) => m.set(w.id, w)));
    return m;
  }, [data?.pages]);

  // Vilken markering ett ord tillhör (aktiva går före avvisade)
  const itemByWord = useMemo(() => {
    const m = new Map<string, Item>();
    for (const it of data?.items ?? []) {
      for (const w of it.word_ids ?? []) {
        const cur = m.get(w);
        if (!cur || (!isActive(cur) && isActive(it))) m.set(w, it);
      }
    }
    return m;
  }, [data?.items]);

  // Normaliserad text per sida, för att hitta samma ord/fras på andra ställen
  const normPages = useMemo(
    () => (data?.pages ?? []).map((p) => ({ index: p.index, ids: p.words.map((w) => w.id), text: p.words.map((w) => norm(w.text)) })),
    [data?.pages],
  );

  /** Alla ställen i dokumentet där ordsekvensen förekommer (inklusive det ursprungliga). */
  const findOccurrences = useCallback(
    (wordIds: string[]) => {
      const target = wordIds.map((w) => norm(wordsById.get(w)?.text ?? ""));
      if (!target.some(Boolean)) return [];
      const out: { page: number; ids: string[] }[] = [];
      for (const p of normPages) {
        for (let i = 0; i + target.length <= p.text.length; i++) {
          if (target.every((t, k) => p.text[i + k] === t)) {
            out.push({ page: p.index, ids: p.ids.slice(i, i + target.length) });
            i += target.length - 1;
          }
        }
      }
      return out;
    },
    [normPages, wordsById],
  );

  const textOf = useCallback(
    (ids: string[]) => ids.map((w) => wordsById.get(w)?.text ?? "").join(" "),
    [wordsById],
  );
  const textKey = useCallback(
    (it: Item) => (it.word_ids?.length ? it.word_ids.map((w) => norm(wordsById.get(w)?.text ?? "")).join(" ") : null),
    [wordsById],
  );

  const patch = useCallback(
    async (ops: Op[]): Promise<Item[] | null> => {
      if (!ops.length) return null;
      setBusy(true);
      try {
        const res = await fetch(`/api/documents/${id}/items`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ops }),
        });
        const body = (await res.json()) as { items?: Item[]; error?: string };
        if (!res.ok || !body.items) throw new Error(body.error ?? "Ändringen kunde inte sparas");
        setData((d) => (d ? { ...d, items: body.items! } : d));
        return body.items;
      } catch (e) {
        notify((e as Error).message, "error");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [id, notify],
  );

  const groundFor = useCallback((cat: string) => data?.defaultGrounds[cat] ?? "GDPR", [data?.defaultGrounds]);

  /** Lägg till en manuell markering, och (om valt) samma ord/fras överallt i dokumentet. */
  const addWords = useCallback(
    async (page: number, sequence: string[]) => {
      const free = (ids: string[]) =>
        ids.filter((w) => {
          const it = itemByWord.get(w);
          return !it || !isActive(it);
        });
      const category = newCategory;
      const legal_ground = groundFor(category);
      const ops: Op[] = [];
      const first = free(sequence);
      if (first.length) ops.push({ op: "add", page, word_ids: first, category, legal_ground });

      let extra: Op[] = [];
      if (allOccurrences) {
        const own = new Set(sequence);
        extra = findOccurrences(sequence)
          .filter((occ) => !occ.ids.some((w) => own.has(w)))
          .map((occ) => ({ ...occ, ids: free(occ.ids) }))
          .filter((occ) => occ.ids.length > 0)
          .map((occ) => ({ op: "add", page: occ.page, word_ids: occ.ids, category, legal_ground }) as Op);
      }
      const text = textOf(sequence);
      if (extra.length > CONFIRM_OCCURRENCES) {
        const ok = await confirm({
          title: "Markera alla förekomster?",
          message: `"${text}" förekommer på ytterligare ${extra.length} ställen i dokumentet. Vill du markera alla?`,
          confirmText: "Markera alla",
          cancelText: "Bara den här",
        });
        if (!ok) extra = [];
      }
      if (!ops.length && !extra.length) return;

      const before = new Set((data?.items ?? []).map((i) => i.id));
      const after = await patch([...ops, ...extra]);
      if (!after || !extra.length) return;
      const added = after.filter((i) => !before.has(i.id)).map((i) => i.id);
      const pagesHit = new Set(extra.map((o) => (o as { page: number }).page).concat(first.length ? [page] : [])).size;
      notify(`"${text}" markerades på ${added.length} ställen (${pagesHit} sidor)`, "success", {
        label: "Ångra",
        onClick: () => void patch(added.map((id) => ({ op: "remove", id }) as Op)),
      });
    },
    [itemByWord, newCategory, groundFor, allOccurrences, findOccurrences, textOf, confirm, data?.items, patch, notify],
  );

  /** Växla en markering, och (om valt) alla markeringar med samma text. */
  const toggleItem = useCallback(
    async (it: Item) => {
      const wasActive = isActive(it);
      const key = textKey(it);
      const group =
        allOccurrences && key
          ? (data?.items ?? []).filter((o) => isActive(o) === wasActive && textKey(o) === key)
          : [it];
      const ops: Op[] = group.map((o) =>
        wasActive
          ? o.source === "manual" ? { op: "remove", id: o.id } : { op: "set", id: o.id, decision: "rejected" }
          : { op: "set", id: o.id, decision: "accepted" },
      );
      if (!(await patch(ops)) || group.length < 2) return;
      const undo: Op[] = group.map((o) =>
        !wasActive
          ? { op: "set", id: o.id, decision: "rejected" }
          : o.source === "manual"
            ? { op: "add", page: o.page, word_ids: o.word_ids ?? [], category: o.category, legal_ground: o.legal_ground ?? undefined }
            : { op: "set", id: o.id, decision: "accepted" },
      );
      notify(`"${textOf(it.word_ids ?? [])}" ${wasActive ? "avmarkerades" : "återställdes"} på ${group.length} ställen`, "info", {
        label: "Ångra",
        onClick: () => void patch(undo),
      });
    },
    [allOccurrences, data?.items, textKey, textOf, patch, notify],
  );

  const onWordClick = useCallback(
    (page: Page, index: number, e: ReactMouseEvent) => {
      const word = page.words[index];
      const last = lastClick.current;
      lastClick.current = { page: page.index, index };

      if (e.shiftKey && last && last.page === page.index && last.index !== index) {
        const [a, b] = [Math.min(last.index, index), Math.max(last.index, index)];
        void addWords(page.index, page.words.slice(a, b + 1).map((w) => w.id));
        return;
      }

      const it = itemByWord.get(word.id);
      if (it) void toggleItem(it);
      else void addWords(page.index, [word.id]);
    },
    [itemByWord, toggleItem, addWords],
  );

  async function redact(count: number) {
    const ok = await confirm({
      title: "Maskera dokument?",
      message:
        `${count} markering(ar) maskeras med svart och texten under tas bort permanent ur dokumentet. ` +
        "Arbetskopian raderas och endast den maskerade PDF:en sparas (i 30 dagar). Det går inte att ändra markeringarna efteråt.",
      confirmText: "Maskera dokument",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/documents/${id}/redact`, { method: "POST" });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Maskeringen misslyckades");
      setDone(true);
      notify("Dokumentet är maskerat", "success");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (loadError && !data) return <Alert severity="error">{loadError}</Alert>;
  if (!data) return <LinearProgress />;

  const { document: doc } = data;

  if (done || doc.status === "redacted") {
    return (
      <Paper variant="outlined" sx={{ p: 4, maxWidth: 640, mx: "auto" }}>
        <Stack spacing={2}>
          <Typography variant="h5">Dokumentet är maskerat</Typography>
          <Typography color="text.secondary">
            &quot;{doc.filename}&quot; har maskerats. Texten under de svarta fälten är borttagen ur filen och arbetskopian är raderad.
            Det maskerade dokumentet finns under Mina dokument i 30 dagar.
          </Typography>
          <Stack direction="row" spacing={2}>
            <Button variant="contained" startIcon={<Download />} href={`/api/documents/${id}/download`}>
              Hämta maskerad PDF
            </Button>
            <Button component={Link} href="/">Till Mina dokument</Button>
          </Stack>
        </Stack>
      </Paper>
    );
  }

  const active = data.items.filter(isActive);
  const rejected = data.items.filter((i) => !isActive(i));
  const snippet = (it: Item) =>
    it.word_ids?.length ? it.word_ids.map((w) => wordsById.get(w)?.text ?? "").join(" ") : "Markerad yta";

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "calc(100vh - 64px - 64px)" }}>
      {/* Verktygsrad */}
      <Paper variant="outlined" sx={{ p: 1.5, mb: 2, display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 600, mr: "auto" }} noWrap>
          {doc.filename}
        </Typography>
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value="click"><Tooltip title="Klicka på ord (shift-klick markerar ett intervall)"><TouchApp fontSize="small" /></Tooltip></ToggleButton>
          <ToggleButton value="draw"><Tooltip title="Rita en yta (t.ex. bild eller signatur)"><CropFree fontSize="small" /></Tooltip></ToggleButton>
        </ToggleButtonGroup>
        <TextField select size="small" label="Kategori för nya markeringar" value={newCategory} sx={{ minWidth: 240 }}
          onChange={(e) => setNewCategory(e.target.value)}>
          {Object.keys(CATEGORIES).map((c) => <MenuItem key={c} value={c}>{categoryLabel(c)}</MenuItem>)}
        </TextField>
        <Tooltip title="Markera eller avmarkera samma ord/fras på alla sidor, t.ex. ett målnummer eller namn">
          <FormControlLabel
            control={<Switch size="small" checked={allOccurrences} onChange={(e) => setAllOccurrences(e.target.checked)} />}
            label="Alla förekomster"
          />
        </Tooltip>
        <Box>
          <IconButton onClick={() => setScale((s) => Math.max(0.6, s - 0.2))}><ZoomOut /></IconButton>
          <IconButton onClick={() => setScale((s) => Math.min(3, s + 0.2))}><ZoomIn /></IconButton>
        </Box>
        <Button variant="contained" color="secondary" disabled={busy} onClick={() => void redact(active.length)}>
          Maskera dokument
        </Button>
      </Paper>
      {busy && <LinearProgress sx={{ mb: 1 }} />}
      {!doc.has_text_layer && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          Dokumentet saknar textlager (troligen inskannat). Inga förslag kunde tas fram. Markera ytor manuellt med ritverktyget.
        </Alert>
      )}

      <Box sx={{ display: "flex", gap: 2, flex: 1, minHeight: 0 }}>
        {/* Sidor */}
        <Box sx={{ flex: 1, overflow: "auto", bgcolor: "grey.200", borderRadius: 1, p: 2 }}>
          {!pdf || !data.pages ? (
            <LinearProgress />
          ) : (
            <Stack spacing={2}>
              {data.pages.map((page) => (
                <PdfPage key={page.index} pdf={pdf} pageIndex={page.index} width={page.width} height={page.height} scale={scale}>
                  <PageOverlay
                    page={page}
                    scale={scale}
                    mode={mode}
                    items={data.items.filter((i) => i.page === page.index)}
                    itemByWord={itemByWord}
                    onWordClick={onWordClick}
                    onItemClick={toggleItem}
                    onDraw={(rect) =>
                      void patch([{ op: "add", page: page.index, rect, category: newCategory, legal_ground: groundFor(newCategory) }])
                    }
                  />
                </PdfPage>
              ))}
            </Stack>
          )}
        </Box>

        {/* Sidopanel */}
        <Paper variant="outlined" sx={{ width: 400, overflow: "auto", flexShrink: 0 }}>
          <Box sx={{ p: 2 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Markeringar att maskera ({active.length})</Typography>
            <Typography variant="body2" color="text.secondary">
              Klicka på ett ord i dokumentet för att lägga till eller ta bort markering. Ange grund för varje maskering.
            </Typography>
          </Box>
          <Divider />
          <List dense disablePadding>
            {active.map((it) => (
              <ListItem key={it.id} divider sx={{ display: "block", py: 1 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
                  <Chip size="small" label={categoryLabel(it.category)}
                    sx={{ bgcolor: color(it.category), color: "white", maxWidth: 180 }} />
                  <Typography variant="caption" color="text.secondary">
                    s. {it.page + 1}{it.source === "auto" && it.score != null ? ` · ${Math.round(it.score * 100)} %` : " · manuell"}
                  </Typography>
                  <Box sx={{ flex: 1 }} />
                  <Tooltip title={it.source === "auto" ? "Avvisa förslaget" : "Ta bort markeringen"}>
                    <IconButton size="small" onClick={() => void toggleItem(it)}><Close fontSize="small" /></IconButton>
                  </Tooltip>
                </Stack>
                <Typography variant="body2" sx={{ mb: 1, wordBreak: "break-word" }}>{snippet(it)}</Typography>
                <TextField select size="small" fullWidth label="Grund" value={it.legal_ground ?? ""}
                  error={!it.legal_ground}
                  onChange={(e) => void patch([{ op: "set", id: it.id, legal_ground: e.target.value }])}>
                  {data.legalGrounds.map((g) => <MenuItem key={g.code} value={g.code}>{g.code} – {g.title}</MenuItem>)}
                </TextField>
              </ListItem>
            ))}
          </List>
          {rejected.length > 0 && (
            <>
              <Box sx={{ p: 2, pb: 0 }}>
                <Typography variant="subtitle2" color="text.secondary">Avvisade förslag ({rejected.length})</Typography>
              </Box>
              <List dense>
                {rejected.map((it) => (
                  <ListItem key={it.id}
                    secondaryAction={
                      <Tooltip title="Återställ"><IconButton size="small" onClick={() => void toggleItem(it)}><Undo fontSize="small" /></IconButton></Tooltip>
                    }>
                    <Typography variant="body2" color="text.secondary" sx={{ textDecoration: "line-through" }}>
                      {snippet(it)} <Typography component="span" variant="caption">({categoryLabel(it.category)})</Typography>
                    </Typography>
                  </ListItem>
                ))}
              </List>
            </>
          )}
        </Paper>
      </Box>

    </Box>
  );
}

type OverlayProps = {
  page: Page;
  scale: number;
  mode: "click" | "draw";
  items: Item[];
  itemByWord: Map<string, Item>;
  onWordClick: (page: Page, index: number, e: ReactMouseEvent) => void;
  onItemClick: (it: Item) => void;
  onDraw: (rect: { x0: number; y0: number; x1: number; y1: number }) => void;
};

function PageOverlay({ page, scale, mode, items, itemByWord, onWordClick, onItemClick, onDraw }: OverlayProps) {
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const toPt = (e: ReactMouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };

  const boxSx = (b: { x0: number; y0: number; x1: number; y1: number }) => ({
    position: "absolute" as const,
    left: b.x0 * scale,
    top: b.y0 * scale,
    width: (b.x1 - b.x0) * scale,
    height: (b.y1 - b.y0) * scale,
  });

  const wordBox = (w: Word) => ({ x0: w.bbox[0], y0: w.bbox[1], x1: w.bbox[2], y1: w.bbox[3] });

  return (
    <Box
      ref={ref}
      sx={{ position: "absolute", inset: 0, cursor: mode === "draw" ? "crosshair" : "default" }}
      onMouseDown={(e) => {
        if (mode !== "draw" || e.button !== 0) return;
        const p = toPt(e);
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onMouseMove={(e) => {
        if (!drag) return;
        const p = toPt(e);
        setDrag({ ...drag, x1: p.x, y1: p.y });
      }}
      onMouseUp={() => {
        if (!drag) return;
        const r = {
          x0: Math.max(0, Math.min(drag.x0, drag.x1)),
          y0: Math.max(0, Math.min(drag.y0, drag.y1)),
          x1: Math.min(page.width, Math.max(drag.x0, drag.x1)),
          y1: Math.min(page.height, Math.max(drag.y0, drag.y1)),
        };
        setDrag(null);
        if (r.x1 - r.x0 > 3 && r.y1 - r.y0 > 3) onDraw(r);
      }}
    >
      {/* Klickbara ord */}
      {page.words.map((w, idx) => {
        const it = itemByWord.get(w.id);
        const on = it && isActive(it);
        return (
          <Box
            key={w.id}
            title={it ? `${categoryLabel(it.category)}${on ? "" : " (avvisad)"}` : undefined}
            onClick={(e) => mode === "click" && onWordClick(page, idx, e)}
            sx={{
              ...boxSx(wordBox(w)),
              pointerEvents: mode === "click" ? "auto" : "none",
              cursor: "pointer",
              borderRadius: "2px",
              ...(on
                ? {
                    bgcolor: it.decision === "suggested" ? rs.suggested : rs.confirmed,
                    outline: `${rs.outlineWidth}px solid ${color(it.category)}`,
                  }
                : it
                  ? { outline: rs.rejectedOutline }
                  : { "&:hover": { bgcolor: rs.hover } }),
            }}
          />
        );
      })}

      {/* Fria ytor (utan ord) */}
      {items
        .filter((it) => !it.word_ids?.length)
        .map((it) => (
          <Box
            key={it.id}
            title={`${categoryLabel(it.category)} – klicka för att ta bort`}
            onClick={() => mode === "click" && onItemClick(it)}
            sx={{
              ...boxSx(it),
              pointerEvents: mode === "click" ? "auto" : "none",
              cursor: "pointer",
              bgcolor: isActive(it) ? rs.confirmed : "transparent",
              outline: `${rs.outlineWidth}px solid ${color(it.category)}`,
            }}
          />
        ))}

      {drag && (
        <Box sx={{ ...boxSx({ x0: Math.min(drag.x0, drag.x1), y0: Math.min(drag.y0, drag.y1), x1: Math.max(drag.x0, drag.x1), y1: Math.max(drag.y0, drag.y1) }),
          bgcolor: rs.drawing, outline: `${rs.outlineWidth}px dashed`, outlineColor: "secondary.main", pointerEvents: "none" }} />
      )}
    </Box>
  );
}
