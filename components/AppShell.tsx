"use client";

import { AppBar, Box, Button, Container, Toolbar, Typography } from "@mui/material";
import { signOut, useSession } from "next-auth/react";
import BrandLogo from "./BrandLogo";
import SourceLink from "./SourceLink";
import { layout } from "@/theme";
import Link from "next/link";
import type { ReactNode } from "react";

export default function AppShell({ children, maxWidth = "lg" }: { children: ReactNode; maxWidth?: "lg" | "xl" | false }) {
  const { data: session } = useSession();
  const light = layout.header === "light";
  return (
    <Box sx={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <AppBar
        position="sticky"
        elevation={0}
        color={light ? "inherit" : "primary"}
        sx={light ? { bgcolor: "background.paper", borderBottom: 1, borderColor: "divider" } : undefined}
      >
        <Toolbar sx={{ gap: 2 }}>
          <Box component={Link} href="/" sx={{ color: "inherit", textDecoration: "none", flexGrow: 1, minWidth: 0 }}>
            <BrandLogo height={layout.headerLogoHeight} color={light ? "primary.main" : "inherit"} />
          </Box>
          <Button color="inherit" component={Link} href="/">
            Mina dokument
          </Button>
          <Button color="inherit" component={Link} href="/settings">
            Inställningar
          </Button>
          {session?.user?.role === "admin" && (
            <Button color="inherit" component={Link} href="/admin">
              Administration
            </Button>
          )}
          {session?.user && (
            <>
              <Typography variant="body2" sx={{ opacity: 0.85, display: { xs: "none", md: "block" } }}>
                {session.user.name ?? session.user.email}
              </Typography>
              <Button color={light ? "primary" : "inherit"} variant="outlined" size="small" onClick={() => signOut({ callbackUrl: "/login" })}>
                Logga ut
              </Button>
            </>
          )}
        </Toolbar>
      </AppBar>
      <Container maxWidth={maxWidth} sx={{ py: 4, flexGrow: 1 }}>
        {children}
      </Container>
      <Box component="footer" sx={{ py: 2 }}>
        <SourceLink />
      </Box>
    </Box>
  );
}
