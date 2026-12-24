import { Suspense } from "react";
import SamlComplete from "./SamlComplete";

export default function SamlCompletePage() {
  return (
    <Suspense>
      <SamlComplete />
    </Suspense>
  );
}
