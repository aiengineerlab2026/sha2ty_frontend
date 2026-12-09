import { Suspense } from "react";
import { CollectionsPage } from "@/components/collections/CollectionsPage";

export default function Collections() {
  return (
    <Suspense fallback={null}>
      <CollectionsPage />
    </Suspense>
  );
}
