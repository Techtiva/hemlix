/**
 * Hemlix grafiska tema.
 *
 * Här styr en utvecklare appens utseende: namn, färger, typsnitt, former och komponentstilar.
 * Allt UI hämtar sina värden härifrån, så en ändring här slår igenom i hela appen.
 * (Administratörer kan själva bara byta logga och favicon, under Administration → Varumärke.)
 *
 * Tips: ändra främst `palette` och `fonts` – komponentstilarna längre ner bygger på dem.
 */
import { createTheme, type ThemeOptions } from "@mui/material/styles";
import { svSE } from "@mui/material/locale";

// ---------------------------------------------------------------------------
// Varumärke
// ---------------------------------------------------------------------------

export const brand = {
  /** Produktnamn: sidhuvud, inloggningssida och webbläsarflik. */
  appName: "Hemlix",
  /** Undertitel på inloggningssidan. */
  tagline: "Maskering av personuppgifter och sekretessuppgifter",
  /** Visa appnamnet bredvid loggan i sidhuvudet (sätt false om loggan redan innehåller namnet). */
  showNameWithLogo: true,
} as const;

// ---------------------------------------------------------------------------
// Färger
// ---------------------------------------------------------------------------

export const palette = {
  primary: "#1f3a5f", // marinblå – sidhuvud, knappar, länkar
  primaryDark: "#152a46",
  accent: "#b3261e", // röd – "Maskera dokument" och andra slutgiltiga åtgärder
  redaction: "#0b0f14", // maskeringssvart
  background: "#f5f6f8",
  surface: "#ffffff",
  border: "#dfe3e8",
  text: "#1b2430",
  textMuted: "#5b6675",
  success: "#2e7d32",
  warning: "#ed6c02",
  error: "#c62828",
  info: "#0277bd",
} as const;

/** Färg per kategori i granskningsvyn (kant på markeringar och etiketter i sidopanelen). */
export const categoryColors: Record<string, string> = {
  PERSON: "#e53935",
  PERSONNUMMER: "#8e24aa",
  SAMORDNINGSNUMMER: "#8e24aa",
  PLATS: "#fb8c00",
  ADRESS: "#fb8c00",
  POSTNUMMER: "#fb8c00",
  ORGANISATION: "#3949ab",
  TELEFON: "#00897b",
  EPOST: "#00897b",
  KONTO: "#6d4c41",
  IBAN: "#6d4c41",
  REGNR: "#546e7a",
  IP: "#546e7a",
  DIARIENUMMER: "#5d4037",
  KANSLIG: "#d81b60",
  EGEN_TERM: "#1e88e5",
  MANUELL: "#212121",
};

/** Hur markeringar ritas ovanpå dokumentet i granskningsvyn. */
export const redactionStyle = {
  suggested: "rgba(11, 15, 20, 0.55)", // föreslagen – texten anas under
  confirmed: "rgba(11, 15, 20, 0.80)", // godkänd/tillagd
  rejectedOutline: "1px dashed rgba(0, 0, 0, 0.45)",
  hover: "rgba(255, 213, 0, 0.35)", // ord under muspekaren
  drawing: "rgba(11, 15, 20, 0.40)", // yta som ritas
  outlineWidth: 2,
} as const;

// ---------------------------------------------------------------------------
// Typografi och layout
// ---------------------------------------------------------------------------

export const fonts = {
  /** --font-geist-sans laddas i app/layout.tsx via next/font. */
  body: "var(--font-geist-sans), 'Segoe UI', Arial, sans-serif",
  mono: "var(--font-geist-mono), Consolas, monospace",
} as const;

export const layout = {
  /** "primary" = sidhuvud i primärfärg, "light" = vitt sidhuvud med linje (passar mörka loggor). */
  header: "primary" as "primary" | "light",
  /** Loggans höjd i sidhuvudet respektive på inloggningssidan (px). */
  headerLogoHeight: 34,
  loginLogoHeight: 48,
  radius: 8,
};

// ---------------------------------------------------------------------------
// Återkoppling till användaren (Snackbar och bekräftelsedialoger, se components/Feedback.tsx)
// ---------------------------------------------------------------------------

export const feedback = {
  /** Var meddelanden visas. */
  position: { vertical: "bottom", horizontal: "center" } as { vertical: "top" | "bottom"; horizontal: "left" | "center" | "right" },
  /** Hur länge meddelanden visas (ms) per typ. null = tills användaren stänger. */
  duration: { success: 3500, info: 4500, warning: 6000, error: 8000 } as Record<
    "success" | "info" | "warning" | "error",
    number | null
  >,
  /** "filled" = färgad bakgrund, "standard" = ljus bakgrund med färgad ikon. */
  variant: "filled" as "filled" | "standard" | "outlined",
  /** Bredd på bekräftelsedialoger. */
  dialogMaxWidth: "xs" as "xs" | "sm" | "md",
};

// ---------------------------------------------------------------------------
// MUI-tema
// ---------------------------------------------------------------------------

const options: ThemeOptions = {
  palette: {
    mode: "light",
    primary: { main: palette.primary, dark: palette.primaryDark },
    secondary: { main: palette.accent },
    success: { main: palette.success },
    warning: { main: palette.warning },
    error: { main: palette.error },
    info: { main: palette.info },
    background: { default: palette.background, paper: palette.surface },
    text: { primary: palette.text, secondary: palette.textMuted },
    divider: palette.border,
  },
  typography: {
    fontFamily: fonts.body,
    h5: { fontWeight: 700, letterSpacing: -0.2 },
    h6: { fontWeight: 600 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  shape: { borderRadius: layout.radius },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
    },
    MuiAppBar: {
      styleOverrides: { root: { backgroundImage: "none" } },
    },
    MuiPaper: {
      styleOverrides: { outlined: { borderColor: palette.border } },
    },
    MuiTableCell: {
      styleOverrides: { head: { fontWeight: 600, color: palette.textMuted } },
    },
    MuiChip: {
      styleOverrides: { root: { fontWeight: 500 } },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: "none", fontWeight: 600 } },
    },
    // Alla snackbars centreras som standard
    MuiSnackbar: {
      defaultProps: { anchorOrigin: feedback.position },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: layout.radius * 1.5 } },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontWeight: 700 } },
    },
  },
};

export const appTheme = createTheme(options, svSE);
