"use client";

/** A catalogue model's 3D viewer for the mobile app's browser view, as on its product page (CatalogDetail). */

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ModelViewer } from "@/components/vendor/ModelViewer";
import { useAppLocale, useT } from "@/lib/i18n";
import { fetchCatalogModel } from "@/lib/plan/api";
import type { CatalogModel } from "@/lib/plan/types";

export function AppModel({ id }: { id: string }) {
  const t = useT();
  useAppLocale();
  const [model, setModel] = useState<CatalogModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetchCatalogModel(id).then((m) => (m?.glb_url ? setModel(m) : setError("This model is not in the catalogue.")), (e: Error) => setError(e.message));
  }, [id]);
  if (error) return <p className="p-6 text-center text-sm text-red-700">{t(error)}</p>;
  if (!model) return <Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" aria-label={t("Loading…")} />;
  const dims = model.width_m && model.height_m ? { width: model.width_m, height: model.height_m, ...(model.depth_m ? { depth: model.depth_m } : {}) } : null;
  return <ModelViewer url={model.glb_url} dimensions={dims} parts={model.components ?? null} pose={null} studio compact />;
}
