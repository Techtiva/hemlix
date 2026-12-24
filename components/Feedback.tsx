"use client";

import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, Snackbar,
} from "@mui/material";
import Close from "@mui/icons-material/Close";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { feedback } from "@/theme";

/**
 * All återkoppling till användaren går genom den här providern:
 *  - notify(): kort meddelande i en MUI Snackbar (centrerad, se `feedback` i theme.tsx)
 *  - confirm(): MUI-dialog i stället för webbläsarens confirm()/alert()
 */
export type Severity = "success" | "info" | "warning" | "error";

export type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** "danger" ger röd bekräfta-knapp för oåterkalleliga åtgärder. */
  tone?: "default" | "danger";
  /** Visa bara en OK-knapp (ersätter alert()). */
  alertOnly?: boolean;
};

/** Valfri knapp i snackbaren, t.ex. "Ångra". */
export type NotifyAction = { label: string; onClick: () => void };

type Ctx = {
  notify: (message: string, severity?: Severity, action?: NotifyAction) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
};

const FeedbackContext = createContext<Ctx>({
  notify: () => {},
  confirm: async () => false,
});

export const useFeedback = () => useContext(FeedbackContext);

type Toast = { id: number; message: string; severity: Severity; action?: NotifyAction };

/** Meddelanden med knapp (t.ex. "Ångra") visas minst 8 s så att man hinner reagera. null = ligger kvar tills den stängs. */
const durationFor = (t?: Toast) => {
  if (!t) return null;
  const d = feedback.duration[t.severity];
  return d == null ? null : t.action ? Math.max(d, 8000) : d;
};

export default function FeedbackProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Toast[]>([]);
  const [open, setOpen] = useState(true);
  const nextId = useRef(1);
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  const notify = useCallback((message: string, severity: Severity = "info", action?: NotifyAction) => {
    setQueue((q) => [...q, { id: nextId.current++, message, severity, action }]);
    setOpen(true);
  }, []);

  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ ...options, resolve })),
    [],
  );

  const closeDialog = (ok: boolean) => {
    dialog?.resolve(ok);
    setDialog(null);
  };

  const current = queue[0];
  const ctx = useMemo(() => ({ notify, confirm }), [notify, confirm]);

  return (
    <FeedbackContext.Provider value={ctx}>
      {children}

      <Snackbar
        key={current?.id}
        open={Boolean(current) && open}
        autoHideDuration={durationFor(current)}
        onClose={(_, reason) => reason !== "clickaway" && setOpen(false)}
        slotProps={{ transition: { onExited: () => (setQueue((q) => q.slice(1)), setOpen(true)) } }}
      >
        {current ? (
          <Alert
            severity={current.severity}
            variant={feedback.variant}
            onClose={() => setOpen(false)}
            action={
              current.action ? (
                <>
                  <Button color="inherit" size="small" sx={{ fontWeight: 700 }}
                    onClick={() => (setOpen(false), current.action!.onClick())}>
                    {current.action.label}
                  </Button>
                  <IconButton color="inherit" size="small" aria-label="Stäng" onClick={() => setOpen(false)}>
                    <Close fontSize="small" />
                  </IconButton>
                </>
              ) : undefined
            }
            sx={{ minWidth: 320, maxWidth: 640, boxShadow: 3, whiteSpace: "pre-line" }}
          >
            {current.message}
          </Alert>
        ) : undefined}
      </Snackbar>

      <Dialog open={Boolean(dialog)} onClose={() => closeDialog(false)} maxWidth={feedback.dialogMaxWidth} fullWidth>
        {dialog && (
          <>
            <DialogTitle>{dialog.title}</DialogTitle>
            {dialog.message && (
              <DialogContent>
                {typeof dialog.message === "string" ? <DialogContentText>{dialog.message}</DialogContentText> : dialog.message}
              </DialogContent>
            )}
            <DialogActions sx={{ px: 3, pb: 2 }}>
              {!dialog.alertOnly && <Button onClick={() => closeDialog(false)}>{dialog.cancelText ?? "Avbryt"}</Button>}
              <Button
                variant="contained"
                color={dialog.tone === "danger" ? "secondary" : "primary"}
                onClick={() => closeDialog(true)}
                autoFocus
              >
                {dialog.confirmText ?? "OK"}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </FeedbackContext.Provider>
  );
}
