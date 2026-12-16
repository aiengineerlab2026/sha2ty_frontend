"use client";

import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n";

/** Over a 3D view (its box positioned) until its model is on screen. `className`: a box of its own, while the viewer's
 * code is still loading. Takes no clicks. */
export function LoadingModel({ className }: { className?: string }) {
  const t = useT();
  const card = (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/70 bg-white/85 px-5 py-4 shadow-lg backdrop-blur">
        <Loader2 className="size-7 animate-spin text-brand-amber" aria-hidden />
        <span className="text-xs font-medium text-slate-600">{t("Loading 3D model…")}</span>
      </div>
    </div>
  );
  return className ? <div className={`relative ${className}`}>{card}</div> : card;
}

/** A Suspense fallback inside a Canvas that draws nothing: it tells the page how many models are still loading. */
export function Waiting({ count }: { count: (change: (n: number) => number) => void }) {
  useEffect(() => {
    count((n) => n + 1);
    return () => count((n) => n - 1);
  }, [count]);
  return null;
}
