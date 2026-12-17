"use client";

import { Ruler } from "lucide-react";
import { useT } from "@/lib/i18n";
import { sizeText, type SizeUnit } from "@/lib/plan/meshDimensions";
import type { Dimensions } from "@/lib/plan/modelNormalization";
import { AXES, type SizeAxes } from "./MeshDimensions";

/** The sizes over a 3D view, in one bar: the checkbox turns the lines on the model on or off, each of width, depth and
 * height shows its value (in its line's colour) and hides or shows its own line, and the unit is cm or inches. */
export function SizeBar({ on, onToggle, axes, onAxes, unit, onUnit, size, fine = false }: {
  on: boolean;
  onToggle: () => void;
  axes: SizeAxes;
  onAxes: (axes: SizeAxes) => void;
  unit: SizeUnit;
  onUnit: (unit: SizeUnit) => void;
  /** What is measured now (the whole model, or the part picked), in metres. */
  size: Dimensions | null;
  /** To the millimetre: one part. */
  fine?: boolean;
}) {
  const t = useT();
  const ring = "cursor-pointer outline-none transition focus-visible:ring-2 focus-visible:ring-brand-amber";
  return (
    <div role="group" aria-label={t("Dimensions")} className="flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-3xl sm:gap-1 bg-white p-1 shadow-sm ring-1 ring-slate-200">
      <label title={t(on ? "Hide dimensions" : "Show dimensions")} className="flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 text-sm font-semibold text-brand-navy hover:bg-slate-100 sm:gap-2 sm:px-3">
        <input type="checkbox" checked={on} onChange={onToggle} aria-label={t("Show dimensions")} className="size-4 cursor-pointer accent-brand-navy" />
        <Ruler className="size-4 sm:hidden" aria-hidden />
        <span className="max-sm:hidden">{t("Show dimensions")}</span>
      </label>
      {AXES.map(({ id, label, ink }) => {
        const shown = on && axes[id];
        return (
          <button key={id} type="button" aria-pressed={shown} aria-label={`${t(label)}${size ? ` ${sizeText(size[id], unit, fine)} ${t(unit)}` : ""}`}
            title={t(shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`)}
            // Lines off: a size clicked turns them on with it.
            onClick={() => { onAxes({ ...axes, [id]: !shown }); if (!on) onToggle(); }}
            style={shown ? { background: `${ink}24`, boxShadow: `inset 0 0 0 1.5px ${ink}` } : undefined}
            className={`flex h-10 items-center gap-1 rounded-full px-1.5 sm:gap-2 sm:px-3.5 ${ring} ${shown ? "text-brand-navy" : "text-slate-500 line-through opacity-70 hover:opacity-100"}`}>
            <span className="size-2 shrink-0 rounded-full max-sm:hidden" style={{ background: ink }} aria-hidden />
            <span className="flex flex-col items-center leading-none">
              <span className="text-[10px] font-medium">{t(label)}</span>
              <span className="mt-0.5 text-sm font-semibold tabular-nums leading-none sm:text-[15px]" dir="ltr">{size ? sizeText(size[id], unit, fine) : "–"}</span>
            </span>
          </button>
        );
      })}
      <span className="mx-1 h-6 w-px bg-slate-200 max-sm:hidden" aria-hidden />
      <div role="group" aria-label={t("Unit")} className="flex rounded-full bg-slate-100 p-[3px]">
        {(["cm", "in"] as const).map((u) => (
          <button key={u} type="button" aria-pressed={unit === u} onClick={() => onUnit(u)}
            className={`min-h-[30px] rounded-full px-1.5 text-xs font-semibold sm:px-3 sm:text-[13px] ${ring} ${unit === u ? "bg-brand-navy text-white" : "text-slate-600 hover:text-brand-navy"}`}>
            {t(u)}
          </button>
        ))}
      </div>
    </div>
  );
}
