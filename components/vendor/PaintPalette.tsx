"use client";

import { useState, type CSSProperties } from "react";
import { Check, Search } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import { findShades, PAINT_FAMILIES, SHEENS, shadeName, type PaintFamily, type PaintShade, type Sheen } from "@/lib/designs/paintCatalog";

const svg = (w: number, h: number, body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${body}</svg>`)}")`;
// Wood grain under the paint: long streaks around mid-grey, so the soft light leaves the colour itself as it is.
const GRAIN = svg(240, 120, "<filter id='g' color-interpolation-filters='sRGB' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='0.008 0.22' numOctaves='3' seed='4'/><feColorMatrix values='.6 0 0 0 .2 .6 0 0 0 .2 .6 0 0 0 .2 0 0 0 0 1'/></filter><rect width='100%' height='100%' filter='url(#g)'/>");
const SHINE: Record<Sheen["id"], string> = {
  matte: "linear-gradient(#0000, #0000)",
  satin: "linear-gradient(115deg, #fff0 25%, #ffffff2e 48%, #fff0 72%)",
  gloss: "linear-gradient(115deg, #fff0 30%, #ffffff8c 44%, #ffffff1f 50%, #fff0 62%)",
};

/** Painted wood in this colour and sheen. */
export const paintedWood = (hex: string, sheen: Sheen["id"]): CSSProperties => ({ backgroundColor: hex, backgroundImage: `${SHINE[sheen]}, ${GRAIN}`, backgroundBlendMode: "normal, soft-light" });

/** The furniture paint catalogue: its sheen, a search (name or code, Arabic or English), the families, the shades. */
export function PaintPalette({ value, sheen, onShade, onSheen }: { /** The part's paint name as saved (shadeName). */ value: string | null; sheen: Sheen; onShade: (shade: PaintShade) => void; onSheen: (sheen: Sheen) => void }) {
  const t = useT();
  const arabic = useLocale() === "ar";
  const [query, setQuery] = useState("");
  const [family, setFamily] = useState<PaintFamily | null>(null);
  const found = findShades(query, family);
  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-xs font-semibold text-slate-600">{t("Paint finish")}</p>
        <div role="radiogroup" aria-label={t("Paint finish")} className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {SHEENS.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={sheen.id === s.id} onClick={() => onSheen(s)}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${sheen.id === s.id ? "bg-white text-brand-navy shadow-sm" : "text-slate-600 hover:text-brand-navy"}`}>
              <span className="size-4 rounded-full ring-1 ring-black/10" style={paintedWood("#6b665e", s.id)} aria-hidden /> {t(s.name)}
            </button>
          ))}
        </div>
      </div>
      <label className="relative block">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search a colour or a code…")} aria-label={t("Search paint colours")}
          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pe-3 ps-9 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand-amber focus:bg-white focus:ring-2 focus:ring-brand-amber/20" />
      </label>
      <div role="radiogroup" aria-label={t("Colour family")} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
        {[null, ...PAINT_FAMILIES].map((f) => (
          <button key={f?.id ?? "all"} type="button" role="radio" aria-checked={family === (f?.id ?? null)} onClick={() => setFamily(f?.id ?? null)}
            className={`h-8 shrink-0 rounded-full px-3 text-xs font-semibold transition ${family === (f?.id ?? null) ? "bg-brand-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
            {t(f?.name ?? "All")}
          </button>
        ))}
      </div>
      {!found.length && <p className="text-xs text-slate-500">{t("No colours match.")}</p>}
      <div role="radiogroup" aria-label={t("Paint colour")} className="space-y-3">
        {PAINT_FAMILIES.map((f) => {
          const list = found.filter((s) => s.family === f.id);
          return list.length ? (
            <div key={f.id}>
              {!family && <p className="mb-1.5 text-[11px] font-semibold text-slate-500">{t(f.name)}</p>}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-2">
                {list.map((s) => {
                  const on = value === shadeName(s);
                  return (
                    <button key={s.code} type="button" role="radio" aria-checked={on} aria-label={`${t(s.name)} ${s.code}`} title={`${s.name} · ${s.ar} · ${s.code}`} onClick={() => onShade(s)}
                      className={`relative overflow-hidden rounded-xl border bg-white text-start transition ${on ? "border-brand-amber ring-2 ring-brand-amber/60" : "border-slate-200 hover:border-slate-300 hover:shadow-md"}`}>
                      <span className="block h-14 w-full border-b border-black/5" style={paintedWood(s.hex, sheen.id)} aria-hidden />
                      {on && <span className="absolute end-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-brand-amber text-brand-navy shadow" aria-hidden><Check className="size-3" strokeWidth={3} /></span>}
                      <span className="block px-2 pb-1.5 pt-1">
                        <span className="block text-[12px] font-semibold leading-tight text-slate-800">{t(s.name)}</span>
                        {arabic && <span className="block truncate text-[10px] text-slate-500" dir="ltr">{s.name}</span>}
                        <bdi dir="ltr" className="block text-[10px] leading-snug tabular-nums text-slate-500">{s.code}</bdi>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null;
        })}
      </div>
      <p className="text-[11px] leading-snug text-slate-500">{t("Screens show colours approximately: the carpenter matches the code to a RAL or NCS card.")}</p>
    </div>
  );
}
