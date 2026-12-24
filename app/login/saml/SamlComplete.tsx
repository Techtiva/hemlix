"use client";

import { Box, CircularProgress, Typography } from "@mui/material";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/** Löser in SAML-biljetten mot en next-auth-session och skickar vidare användaren. */
export default function SamlComplete() {
  const params = useSearchParams();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const callbackUrl = params.get("callbackUrl") || "/";
    void signIn("saml", { ticket: params.get("ticket") ?? "", callbackUrl });
  }, [params]);

  return (
    <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <Box sx={{ textAlign: "center" }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }}>Slutför inloggningen…</Typography>
      </Box>
    </Box>
  );
}
