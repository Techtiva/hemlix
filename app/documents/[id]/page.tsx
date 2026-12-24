import { Suspense } from "react";
import { LinearProgress } from "@mui/material";
import AppShell from "@/components/AppShell";
import RedactionViewer from "@/components/RedactionViewer";

export default function DocumentPage() {
  return (
    <AppShell maxWidth={false}>
      <Suspense fallback={<LinearProgress />}>
        <RedactionViewer />
      </Suspense>
    </AppShell>
  );
}
