"use client";

import { Box, Tab, Tabs, Typography } from "@mui/material";
import { useState } from "react";
import AuditLog from "./AuditLog";
import AuthSettings from "./AuthSettings";
import BrandingSettings from "./BrandingSettings";
import UsersAdmin from "./UsersAdmin";

export default function AdminPanel() {
  const [tab, setTab] = useState(0);
  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Administration</Typography>
      <Tabs value={tab} onChange={(_, v: number) => setTab(v)} sx={{ mb: 3, borderBottom: 1, borderColor: "divider" }}>
        <Tab label="Inloggning" />
        <Tab label="Användare" />
        <Tab label="Granskningslogg" />
        <Tab label="Varumärke" />
      </Tabs>
      {tab === 0 && <AuthSettings />}
      {tab === 1 && <UsersAdmin />}
      {tab === 2 && <AuditLog />}
      {tab === 3 && <BrandingSettings />}
    </Box>
  );
}
