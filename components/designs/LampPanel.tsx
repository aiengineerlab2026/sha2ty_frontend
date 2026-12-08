"use client";

import { useT } from "@/lib/i18n";
import { DECORATIONS, type Decoration, type LetterLamp } from "@/lib/designs/letterLamp";
import { MAX_TEXT, TEXT_FONTS } from "@/lib/designs/text";

const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";
const seg = (on: boolean) => `flex-1 rounded-md px-2 py-1.5 text-xs font-semibold transition ${on ? "bg-white text-brand-navy shadow-sm" : "text-slate-500 hover:text-brand-navy"}`;
const DECO_LABEL: Record<Decoration, string> = { star: "Star", moon: "Moon", heart: "Heart" };

/** The letter lamp's settings: its letter, the name cut through it, the shapes, its size and its body. The lamp is
 * rebuilt as they change (in the browser, no AI). What does not fit in the letter is listed. */
export function LampPanel({ lamp, dropped, onChange }: { lamp: LetterLamp; dropped: string[]; onChange: (patch: Partial<LetterLamp>) => void }) {
  const t = useT();
  const cm = (v: number) => Math.round(v * 1000) / 10;
  const size = (key: "width" | "height" | "depth", min: number, max: number) => (
    <label className="block space-y-1">
      <span className="text-xs text-slate-500">{t(key === "width" ? "Width" : key === "height" ? "Height" : "Depth")} ({t("cm")})</span>
      <input type="number" min={min * 100} max={max * 100} step={0.5} value={cm(lamp[key])} onChange={(e) => { const v = Number(e.target.value) / 100; if (v >= min && v <= max) onChange({ [key]: v }); }} className={field} />
    </label>
  );
  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-sm">
      <p className="font-semibold text-brand-navy">{t("Letter lamp")}</p>
      <div className="grid grid-cols-[5rem_1fr] gap-2">
        <label className="block space-y-1">
          <span className="text-xs text-slate-500">{t("Letter")}</span>
          <input dir="auto" value={lamp.letter} maxLength={2} onChange={(e) => e.target.value.trim() && onChange({ letter: e.target.value.trim() })} className={`${field} text-center text-lg font-bold`} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-slate-500">{t("Name cut through it")}</span>
          <input dir="auto" value={lamp.name} maxLength={Math.min(MAX_TEXT, 40)} onChange={(e) => onChange({ name: e.target.value })} placeholder={t("e.g. Sara or سارة")} className={field} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-xs text-slate-500">{t("Font")}</span>
          <select value={lamp.font} onChange={(e) => onChange({ font: e.target.value as LetterLamp["font"] })} className={field}>
            {TEXT_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </label>
        <div className="space-y-1">
          <span className="text-xs text-slate-500">{t("Name direction")}</span>
          <div className="flex h-10 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label={t("Name direction")}>
            {(["vertical", "horizontal"] as const).map((o) => (
              <button key={o} type="button" role="radio" aria-checked={lamp.name_orientation === o} onClick={() => onChange({ name_orientation: o })} className={seg(lamp.name_orientation === o)}>{t(o === "horizontal" ? "Across" : "Stacked")}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">{size("width", 0.08, 1.2)}{size("height", 0.1, 1.2)}{size("depth", 0.02, 0.2)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-slate-500">{t("Shapes")}</span>
        {DECORATIONS.map((d) => {
          const on = lamp.decorations.includes(d);
          return <button key={d} type="button" aria-pressed={on} onClick={() => onChange({ decorations: on ? lamp.decorations.filter((x) => x !== d) : [...lamp.decorations, d] })} className={`h-8 rounded-full px-3 text-xs font-semibold transition ${on ? "bg-brand-navy text-white" : "border border-slate-200 bg-white text-slate-600"}`}>{t(DECO_LABEL[d])}</button>;
        })}
      </div>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <div className="flex h-10 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label={t("Body")}>
          {(["wood", "mdf", "acrylic"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={lamp.body_material === m} onClick={() => onChange({ body_material: m })} className={seg(lamp.body_material === m)}>{t(m === "wood" ? "Wood" : m === "mdf" ? "MDF" : "Acrylic")}</button>
          ))}
        </div>
        <input type="color" value={lamp.body_color} onChange={(e) => onChange({ body_color: e.target.value })} aria-label={t("Body colour")} className="h-10 w-14 cursor-pointer rounded-lg border border-slate-200 bg-white p-1" />
      </div>
      {dropped.length > 0 && (
        <p className="rounded-lg bg-white px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
          {t("Does not fit inside the letter at this size: {what}. Make the lamp bigger or the name shorter.", { what: dropped.map((d) => (d === "name" ? t("the name") : t(DECO_LABEL[d as Decoration]))).join(", ") })}
        </p>
      )}
    </div>
  );
}
