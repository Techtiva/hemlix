"use client";

import { Box, Typography } from "@mui/material";
import { logoUrl } from "@/lib/brandingShared";
import { brand } from "@/theme";
import { useBranding } from "./Providers";

/** Logga (admin-uppladdad eller Hemlix) + appnamn från theme.tsx. */
export default function BrandLogo({ height, color = "inherit", showName = brand.showNameWithLogo }: {
  height: number;
  color?: string;
  showName?: boolean;
}) {
  const { branding, loaded } = useBranding();
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
      {!loaded ? (
        <Box sx={{ height, width: height }} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- dynamisk bild från API:t
        <img src={logoUrl(branding)} alt={brand.appName} style={{ height, width: "auto", maxWidth: height * 5, display: "block" }} />
      )}
      {showName && (
        <Typography variant="h6" component="span" sx={{ color, fontWeight: 700, letterSpacing: -0.3 }} noWrap>
          {brand.appName}
        </Typography>
      )}
    </Box>
  );
}
