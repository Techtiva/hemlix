"use client";

import {
  Alert, Box, Button, Checkbox, FormControlLabel, IconButton, LinearProgress, MenuItem, Paper, Slider, Stack,
  Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import DeleteOutlined from "@mui/icons-material/DeleteOutlined";
import { useEffect, useState } from "react";
import { useFeedback } from "./Feedback";
import { CATEGORIES, DETECTABLE, categoryLabel } from "@/lib/categories";
import { DEFAULT_SENSITIVE_TERMS, sameAsDefault, type SensitiveTerm } from "@/lib/sensitiveTerms";

type Settings = {
  categories: string[];
  min_score: number;
  custom_terms: string[];
  exclude_terms: string[];
  sensitive_terms: SensitiveTerm[];
  default_grounds: Record<string, string>;
};
type Ground = { code: string; title: string };

export default function SettingsForm() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [grounds, setGrounds] = useState<Ground[]>([]);
  const [terms, setTerms] = useState("");
  const [excludes, setExcludes] = useState("");
  const { notify } = useFeedback();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) return setError("Inställningarna kunde inte läsas");
      const body = (await res.json()) as { settings: Settings; legalGrounds: Ground[] };
      setSettings(body.settings);
      setGrounds(body.legalGrounds);
      setTerms(body.settings.custom_terms.join("\n"));
      setExcludes(body.settings.exclude_terms.join("\n"));
    })();
  }, []);

  if (!settings) return error ? <Alert severity="error">{error}</Alert> : <LinearProgress />;

  const toggle = (c: string) =>
    setSettings({
      ...settings,
      categories: settings.categories.includes(c) ? settings.categories.filter((x) => x !== c) : [...settings.categories, c],
    });

  async function save() {
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...settings, custom_terms: terms.split("\n"), exclude_terms: excludes.split("\n") }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      return notify(err.error ?? "Inställningarna kunde inte sparas", "error");
    }
    const body = (await res.json()) as { settings: Settings };
    setSettings(body.settings);
    setTerms(body.settings.custom_terms.join("\n"));
    setExcludes(body.settings.exclude_terms.join("\n"));
    notify("Inställningarna sparades", "success");
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h5">Inställningar</Typography>
      <Typography color="text.secondary">
        Inställningarna styr vilka förslag som tas fram när du laddar upp ett nytt dokument. Du kan alltid lägga till eller
        ta bort markeringar manuellt i granskningsvyn.
      </Typography>

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Typography variant="h6" sx={{ mb: 2 }}>Kategorier och standardgrund</Typography>
        <Stack spacing={1.5}>
          {[...DETECTABLE, "MANUELL" as const].map((c) => (
            <Box key={c} sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
              <FormControlLabel
                sx={{ minWidth: 320 }}
                control={
                  <Checkbox
                    checked={c === "MANUELL" || settings.categories.includes(c)}
                    disabled={c === "MANUELL"}
                    onChange={() => toggle(c)}
                  />
                }
                label={categoryLabel(c)}
              />
              <TextField
                select
                size="small"
                label="Grund för maskering"
                sx={{ minWidth: 340 }}
                value={settings.default_grounds[c] ?? ""}
                onChange={(e) =>
                  setSettings({ ...settings, default_grounds: { ...settings.default_grounds, [c]: e.target.value } })
                }
              >
                {grounds.map((g) => (
                  <MenuItem key={g.code} value={g.code}>{g.code} – {g.title}</MenuItem>
                ))}
              </TextField>
            </Box>
          ))}
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Typography variant="h6">Lägsta säkerhet för förslag</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Lägre värde ger fler förslag, men också fler felaktiga. Gäller främst namn, platser och organisationer (AI-modellen).
        </Typography>
        <Slider
          sx={{ maxWidth: 480 }}
          min={0.3}
          max={0.99}
          step={0.01}
          value={settings.min_score}
          valueLabelDisplay="on"
          onChange={(_, v) => setSettings({ ...settings, min_score: v as number })}
        />
      </Paper>

      <SensitiveTermsEditor
        value={settings.sensitive_terms}
        enabled={settings.categories.includes("KANSLIG")}
        onChange={(sensitive_terms) => setSettings({ ...settings, sensitive_terms })}
      />

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Typography variant="h6">Egna söktermer</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Ord eller fraser som alltid ska föreslås för maskering ({CATEGORIES.EGEN_TERM}). En per rad.
          Skriv <code>/mönster/</code> för ett reguljärt uttryck.
        </Typography>
        <TextField multiline minRows={4} fullWidth value={terms} onChange={(e) => setTerms(e.target.value)}
          placeholder={"Anna Andersson\n" + String.raw`/DNR-\d+/`} sx={{ "& textarea": { fontFamily: "monospace" } }} />
        <PatternHelp />
      </Paper>

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Typography variant="h6">Undantag – föreslå aldrig</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Ord eller fraser som aldrig ska föreslås för maskering, t.ex. myndighetens eget namn, avdelningar eller
          befattningar som AI-modellen felaktigt tolkar som personuppgifter. En per rad. Du kan fortfarande markera dem manuellt.
          Ett <code>/mönster/</code> utesluter förslag vars hela text matchar mönstret.
        </Typography>
        <TextField multiline minRows={4} fullWidth value={excludes} onChange={(e) => setExcludes(e.target.value)}
          sx={{ "& textarea": { fontFamily: "monospace" } }} />
      </Paper>

      <Box>
        <Button variant="contained" onClick={() => void save()}>Spara inställningar</Button>
      </Box>
    </Stack>
  );
}

const EXAMPLES: [string, string][] = [
  [String.raw`/DNR-\d+/`, "DNR-12345 (diarienummer: DNR- följt av siffror)"],
  [String.raw`/DNR[- ]?\d{4}[-/]\d+/`, "DNR 2024-123, DNR-2024/45"],
  [String.raw`/T \d{3,5}-\d{2}/`, "målnummer, t.ex. T 1234-22"],
  [String.raw`/[A-Z]{2}\d{6}/`, "två bokstäver och sex siffror, t.ex. AB123456"],
  [String.raw`/(?<=Ärende: *)\S+/`, "bara värdet efter \"Ärende:\" – själva ordet Ärende maskeras inte"],
]

function PatternHelp() {
  return (
    <Box component="details" sx={{ mt: 1.5, "& summary": { cursor: "pointer", color: "primary.main", typography: "body2" } }}>
      <summary>Hjälp med mönster (reguljära uttryck)</summary>
      <Typography variant="body2" color="text.secondary" component="div" sx={{ mt: 1 }}>
        <Box component="ul" sx={{ pl: 2.5, my: 0 }}>
          <li><code>\d</code> = siffra, <code>+</code> = en eller flera, <code>{"{4}"}</code> = exakt fyra, <code>?</code> = valfri</li>
          <li><code>[A-Z]</code> = en bokstav, <code>\S</code> = valfritt tecken utom mellanslag, <code>.</code> = valfritt tecken</li>
          <li>Skiftläge spelar ingen roll. Ett mönster matchar aldrig över en radbrytning och högst 200 tecken.</li>
          <li>Undvik <code>.*</code> – det tar med allt till radens slut. Skriv hellre exakt vad som ska följa, t.ex. <code>\d+</code>.</li>
        </Box>
        <Box component="table" sx={{ mt: 1, borderSpacing: "12px 4px", ml: "-12px" }}>
          <tbody>
            {EXAMPLES.map(([p, d]) => (
              <tr key={p}><td><code>{p}</code></td><td>{d}</td></tr>
            ))}
          </tbody>
        </Box>
      </Typography>
    </Box>
  );
}

function SensitiveTermsEditor({ value, enabled, onChange }: {
  value: SensitiveTerm[];
  enabled: boolean;
  onChange: (v: SensitiveTerm[]) => void;
}) {
  const [term, setTerm] = useState("");
  const [context, setContext] = useState(true);
  const sorted = [...value].sort((a, b) => a.term.localeCompare(b.term, "sv"));
  const exists = value.some((t) => t.term.toLocaleLowerCase("sv-SE") === term.trim().toLocaleLowerCase("sv-SE"));

  const add = () => {
    if (!term.trim() || exists) return;
    onChange([...value, { term: term.trim(), context }]);
    setTerm("");
  };
  const update = (t: SensitiveTerm, patch: Partial<SensitiveTerm> | null) =>
    onChange(patch ? value.map((x) => (x === t ? { ...x, ...patch } : x)) : value.filter((x) => x !== t));

  return (
    <Paper variant="outlined" sx={{ p: 3 }}>
      <Typography variant="h6">Känsliga ord</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Ord som tyder på hälsa, sociala förhållanden eller brott föreslås som {CATEGORIES.KANSLIG.toLowerCase()} – ett
        granskningsstöd. Ett ord träffar även böjningar och sammansättningar (<i>beroende</i> → <i>beroendeproblem</i>).
        Tvetydiga ord kan begränsas till meningar som handlar om en person – då flaggas &quot;Personen har ett
        beroendeproblem&quot; men inte &quot;Dokumentet är beroende av ett annat dokument&quot;. En mening räknas som att
        den handlar om en person om den innehåller ett namn, ett personnummer, ord som <i>hon, han, hen, personen,
        klienten, barnet</i> eller ett annat känsligt ord.
      </Typography>
      {!enabled && (
        <Alert severity="info" sx={{ mb: 2 }}>Kategorin {categoryLabel("KANSLIG")} är avstängd ovan, så orden används inte.</Alert>
      )}
      <Stack direction="row" spacing={2} sx={{ alignItems: "center", mb: 2, flexWrap: "wrap", rowGap: 1 }}>
        <TextField size="small" label="Nytt ord, fras eller /mönster/" value={term} sx={{ minWidth: 280 }}
          error={exists} helperText={exists ? "Finns redan i listan" : undefined}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} />
        <FormControlLabel control={<Switch checked={context} onChange={(e) => setContext(e.target.checked)} />}
          label="Bara när det handlar om en person" />
        <Button variant="outlined" onClick={add} disabled={!term.trim() || exists}>Lägg till</Button>
        <Box sx={{ flex: 1 }} />
        <Button disabled={sameAsDefault(value)} onClick={() => onChange(structuredClone(DEFAULT_SENSITIVE_TERMS))}>
          Återställ standardlistan
        </Button>
      </Stack>
      <Box sx={{ maxHeight: 380, overflow: "auto", border: 1, borderColor: "divider", borderRadius: 1 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>Ord ({value.length})</TableCell>
              <TableCell>Bara när det handlar om en person</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {sorted.map((t) => (
              <TableRow key={t.term} hover>
                <TableCell sx={{ fontFamily: t.term.startsWith("/") ? "monospace" : undefined }}>{t.term}</TableCell>
                <TableCell>
                  <Switch size="small" checked={t.context} onChange={(e) => update(t, { context: e.target.checked })} />
                </TableCell>
                <TableCell align="right">
                  <Tooltip title="Ta bort">
                    <IconButton size="small" onClick={() => update(t, null)}><DeleteOutlined fontSize="small" /></IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
        Ändringarna gäller när du sparar inställningarna och för dokument som laddas upp därefter.
      </Typography>
    </Paper>
  );
}
