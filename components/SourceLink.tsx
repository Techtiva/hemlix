import { Link, Typography } from "@mui/material";

/** Länk till källkoden (AGPL-3.0 kräver att användare av nättjänsten kan få den). */
export default function SourceLink() {
  return (
    <Typography variant="caption" color="text.secondary" component="p" sx={{ textAlign: "center", m: 0 }}>
      Hemlix är fri programvara under AGPL-3.0 ·{" "}
      <Link href="/api/source" target="_blank" rel="noopener noreferrer" color="inherit">
        Källkod
      </Link>
    </Typography>
  );
}
