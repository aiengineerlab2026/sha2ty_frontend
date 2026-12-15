import { Minus, Plus } from "lucide-react";
import type { T } from "@/lib/i18n";

/** Over a 3D view, drawn there by OrbitControls: the zoom buttons (`at`: their place, beside the Rotate button; true: the
 * side's middle), and on tablets the gestures, until the first one. */
export function ViewOverlay({ t, hint, at, onZoom }: { t: T; hint: boolean; at: string | boolean; onZoom: (closer: boolean) => void }) {
  const button = "flex size-11 cursor-pointer items-center justify-center text-brand-navy hover:bg-slate-100 active:bg-slate-200";
  return (
    <>
      {at && (
        // A press here is not a touch on the view under it.
        <div onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
          className={`absolute z-10 flex touch-manipulation divide-slate-200 overflow-hidden rounded-full bg-white/95 shadow-md ring-1 ring-slate-200 ${typeof at === "string" ? `divide-x ${at}` : "end-3 top-1/2 -translate-y-1/2 flex-col divide-y"}`}>
          <button type="button" aria-label={t("Zoom in")} onClick={() => onZoom(true)} className={button}><Plus className="size-5" aria-hidden /></button>
          <button type="button" aria-label={t("Zoom out")} onClick={() => onZoom(false)} className={button}><Minus className="size-5" aria-hidden /></button>
        </div>
      )}
      {hint && (
        <p className="pointer-events-none absolute inset-x-0 bottom-16 z-10 mx-auto w-fit max-w-[90%] rounded-full bg-brand-navy/80 px-3 py-1.5 text-center text-xs font-medium text-white backdrop-blur">
          {t("Drag to move · twist two fingers to turn · + and − to zoom")}
        </p>
      )}
    </>
  );
}
