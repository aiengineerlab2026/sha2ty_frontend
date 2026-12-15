"use client";

import { Rotate3d } from "lucide-react";
import { useT } from "@/lib/i18n";

/** Where OrbitControls draws its zoom buttons to sit beside a Rotate button at `bottom-3 end-3` (`zoomButtons={BESIDE_SPIN}`). */
export const BESIDE_SPIN = "bottom-3 end-16";

/** The Rotate toggle over a 3D view: a slow 360° turn (the controls' autoRotate) while on; navy when on. */
export function SpinButton({ on, onToggle, className = "" }: { on: boolean; onToggle: () => void; className?: string }) {
  const t = useT();
  return (
    <button type="button" onClick={onToggle} aria-pressed={on} aria-label={t("Rotate")} title={t(on ? "Stop rotating" : "Rotate")}
      className={`absolute z-20 flex size-11 items-center justify-center rounded-full shadow-md ring-1 transition active:scale-95 ${on ? "bg-brand-navy text-white ring-brand-navy" : "bg-white/95 text-brand-navy ring-slate-200 hover:bg-white"} ${className}`}>
      <Rotate3d className={`size-5 ${on ? "motion-safe:animate-spin [animation-duration:3s]" : ""}`} aria-hidden />
    </button>
  );
}
