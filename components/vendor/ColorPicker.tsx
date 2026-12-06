"use client";

import { Check } from "lucide-react";
import { useRef, useState, type PointerEvent } from "react";
import { useT } from "@/lib/i18n";
import { hexToHsv, hsvToHex } from "@/lib/designs/colour";
import { hexColour } from "./MaterialPicker";

/** Any colour: a saturation / brightness area, a hue slider, a HEX field and popular swatches. Every move is shown
 * on the part (`onInput`, not recorded); letting go records it (`onCommit`, one undo step). */
export function ColorPicker({ value, swatches, onInput, onCommit }: { value: string | null; swatches: [string, string][]; onInput: (hex: string) => void; onCommit: (hex: string) => void }) {
  const t = useT();
  const [hsv, setHsv] = useState<[number, number, number]>(() => hexToHsv(value ?? "#c8a27a"));
  const [hex, setHex] = useState("");
  const area = useRef<HTMLDivElement>(null);
  const shown = hsvToHex(...hsv);
  const frame = useRef(0);
  const live = (next: [number, number, number]) => {
    setHsv(next);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => onInput(hsvToHex(...next)));
  };
  const fromPointer = (e: PointerEvent) => {
    const box = area.current!.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const v = 1 - Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    live([hsv[0], s, v]);
  };
  const commit = (next = shown) => {
    cancelAnimationFrame(frame.current);
    onCommit(next);
  };
  const choose = (c: string) => {
    setHsv(hexToHsv(c));
    onCommit(c);
  };
  const selected = value?.toLowerCase();
  return (
    // The area and the hue run left to right in both languages, as colour pickers do.
    <div className="space-y-3">
      <div
        ref={area}
        dir="ltr"
        role="slider"
        tabIndex={0}
        aria-label={t("Saturation and brightness")}
        aria-valuenow={Math.round(hsv[2] * 100)}
        aria-valuetext={shown.toUpperCase()}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e); }}
        onPointerMove={(e) => e.buttons && fromPointer(e)}
        onPointerUp={() => commit()}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
          if (!step) return;
          e.preventDefault();
          live([hsv[0], Math.min(1, Math.max(0, hsv[1] + step[0])), Math.min(1, Math.max(0, hsv[2] + step[1]))]);
        }}
        onKeyUp={(e) => e.key.startsWith("Arrow") && commit()}
        className="relative h-36 w-full cursor-crosshair touch-none rounded-xl outline-none ring-1 ring-black/10 focus-visible:ring-2 focus-visible:ring-brand-amber"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv[0]} 100% 50%))` }}
      >
        <span className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgba(0,0,0,0.25),0_2px_6px_rgba(0,0,0,0.3)]" style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: shown }} />
      </div>
      <input
        dir="ltr"
        type="range"
        min={0}
        max={359}
        value={Math.round(hsv[0])}
        aria-label={t("Hue")}
        onChange={(e) => live([Number(e.target.value), hsv[1], hsv[2]])}
        onPointerUp={() => commit()}
        onKeyUp={() => commit()}
        className="h-3 w-full cursor-pointer appearance-none rounded-full [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-white [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-transparent [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgba(0,0,0,0.25),0_2px_6px_rgba(0,0,0,0.3)]"
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
      />
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = hexColour(hex); if (v) { choose(v); setHex(""); } }}>
        <span className="size-10 shrink-0 rounded-lg ring-1 ring-black/10" style={{ background: shown }} aria-hidden />
        <input dir="ltr" value={hex} onChange={(e) => setHex(e.target.value)} placeholder={shown.toUpperCase()} aria-label={t("HEX colour")} aria-invalid={hex !== "" && !hexColour(hex)}
          className={`h-10 min-w-0 flex-1 rounded-lg border bg-white px-3 font-mono text-sm uppercase outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20 ${hex !== "" && !hexColour(hex) ? "border-rose-300" : "border-slate-200"}`} />
        <button type="submit" disabled={!hexColour(hex)} className="h-10 shrink-0 rounded-lg bg-brand-navy px-4 text-sm font-semibold text-white transition hover:bg-brand-navy-hover disabled:opacity-40">{t("Apply")}</button>
      </form>
      <div>
        <p className="mb-2 text-xs font-semibold text-slate-600">{t("Popular colours")}</p>
        <div role="radiogroup" aria-label={t("Popular colours")} className="grid grid-cols-7 gap-2">
          {swatches.map(([c, name]) => {
            const on = selected === c.toLowerCase();
            return (
              <button key={c} type="button" role="radio" aria-checked={on} title={t(name)} aria-label={t(name)} onClick={() => choose(c.toLowerCase())}
                className={`relative flex aspect-square items-center justify-center rounded-full transition hover:scale-105 ${on ? "ring-2 ring-brand-amber ring-offset-2" : "ring-1 ring-black/10"}`} style={{ background: c }}>
                {on && <Check className="size-3.5 text-white mix-blend-difference" strokeWidth={3} aria-hidden />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
