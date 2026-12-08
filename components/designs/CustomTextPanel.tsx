"use client";

/** Replaceable text (lib/designs/customText.ts). Customers: "Change text" on a part the vendor marked customisable —
 * the words, font, size, thickness and colour, shown on the model at once, and back to the original. Vendors: mark the
 * selected part as customisable text and set what customers start from and where the new text may go. */

import { useState } from "react";
import { RotateCcw, Type } from "lucide-react";
import { useT } from "@/lib/i18n";
import { ColorPicker } from "@/components/vendor/ColorPicker";
import { SWATCHES } from "./TextPanel";
import { MAX_TEXT, TEXT_FINISHES, TEXT_FONTS, TEXT_LIMITS, cleanText, type TextElement } from "@/lib/designs/text";
import { TEXT_ANCHORS, normalizeSlot, type CustomTextSlot } from "@/lib/designs/customText";
import { NEON_COLOR } from "@/lib/designs/textGeometry";

const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";
const seg = (on: boolean) => `flex-1 rounded-md px-2 py-1.5 text-xs font-semibold transition ${on ? "bg-white text-brand-navy shadow-sm" : "text-slate-500 hover:text-brand-navy"}`;
const cm = (m: number) => Math.round(m * 1000) / 10;
const mm = (m: number) => Math.round(m * 10000) / 10;

/** The customer's text for a customisable part: none yet means the original lettering is shown. */
export function CustomTextPanel({ slot, text, onChange, onReset }: {
  slot: CustomTextSlot;
  text: TextElement | null;
  onChange: (patch: Partial<TextElement>) => void;
  onReset: () => void;
}) {
  const t = useT();
  const [palette, setPalette] = useState(false);
  const neon = slot.geometry === "neon";
  const words = text?.text ?? slot.default_text;
  const size = text?.size ?? slot.height;
  const depth = text?.depth ?? slot.thickness;
  const color = text?.color ?? slot.color ?? (neon ? NEON_COLOR : null);
  return (
    <div className="space-y-3 text-sm">
      <p className="flex items-center gap-2 font-semibold text-brand-navy"><Type className="size-4" aria-hidden />{neon ? t("Neon text") : t("Text on this part")}</p>
      <label className="block space-y-1">
        <span className="text-xs text-slate-500">{t("Text (Arabic or English)")}</span>
        <input dir="auto" value={words} maxLength={MAX_TEXT} placeholder={slot.default_text}
          onChange={(e) => onChange({ text: e.target.value || " " })} onBlur={(e) => !cleanText(e.target.value) && onChange({ text: slot.default_text })} className={field} />
      </label>
      <label className="block space-y-1">
        <span className="text-xs text-slate-500">{t("Font")}</span>
        <select value={text?.font ?? slot.font} onChange={(e) => onChange({ font: e.target.value as TextElement["font"] })} className={field}>
          {TEXT_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-3">
        <span className="w-24 text-xs text-slate-500">{t("Letter height")}</span>
        <input type="range" min={TEXT_LIMITS.size[0]} max={Math.min(TEXT_LIMITS.size[1], Math.max(slot.height * 2, 0.1))} step={0.005} value={size}
          onChange={(e) => onChange({ size: Number(e.target.value) })} className="flex-1 accent-brand-amber" />
        <span className="w-14 text-end text-xs tabular-nums">{cm(size)} {t("cm")}</span>
      </label>
      <label className="flex items-center gap-3">
        <span className="w-24 text-xs text-slate-500">{neon ? t("Tube thickness") : t("Thickness")}</span>
        <input type="range" min={neon ? 0.003 : TEXT_LIMITS.depth[0]} max={neon ? 0.02 : TEXT_LIMITS.depth[1]} step={0.0005} value={depth}
          onChange={(e) => onChange({ depth: Number(e.target.value) })} className="flex-1 accent-brand-amber" />
        <span className="w-14 text-end text-xs tabular-nums">{mm(depth)} {t("mm")}</span>
      </label>
      <div className="flex items-center gap-2">
        <span className="w-24 text-xs text-slate-500">{t("Colour")}</span>
        <button type="button" aria-expanded={palette} onClick={() => setPalette((v) => !v)}
          className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-xs font-semibold ring-1 ring-slate-200">
          <span className="size-5 rounded-md ring-1 ring-black/10" style={{ background: color ?? "repeating-linear-gradient(45deg,#e5e7eb 0 3px,#fff 3px 6px)" }} aria-hidden />
          <span dir="ltr" className="tabular-nums">{color ?? t("The part's own")}</span>
        </button>
      </div>
      {palette && (
        <div className="rounded-xl border border-slate-200 p-2">
          <ColorPicker value={color ?? "#1f2937"} swatches={SWATCHES} onInput={() => undefined} onCommit={(hex) => onChange({ color: hex })} />
        </div>
      )}
      <p className="text-xs text-slate-500">{t("The text is centred and fitted into this part's space, attached where the original was.")}</p>
      {text && (
        <button type="button" onClick={onReset} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-brand-navy hover:bg-slate-50">
          <RotateCcw className="size-3.5" aria-hidden />{t("Reset to original text")}
        </button>
      )}
    </div>
  );
}

/** Vendors and admins: this part is the model's lettering, and customers may change it. */
export function CustomTextSettings({ value, parts, onChange }: {
  value: CustomTextSlot | null;
  /** The model's other parts (to pick the lights that belong to the lettering). */
  parts: { id: string; name: string }[];
  onChange: (slot: CustomTextSlot | null) => void;
}) {
  const t = useT();
  const s = value;
  const set = (patch: Partial<CustomTextSlot>) => onChange(normalizeSlot({ ...(s ?? {}), ...patch }));
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3 text-sm shadow-sm">
      <label className="flex items-center gap-2 font-semibold text-brand-navy">
        <input type="checkbox" checked={Boolean(s)} onChange={(e) => onChange(e.target.checked ? normalizeSlot({}) : null)} />
        <Type className="size-4 text-brand-amber" aria-hidden />{t("Customisable text")}
      </label>
      {s && (
        <>
          <p className="text-xs text-slate-500">{t("Customers can change what this part says. The original model is never changed.")}</p>
          <label className="block space-y-1">
            <span className="text-xs text-slate-500">{t("Default text")}</span>
            <input dir="auto" defaultValue={s.default_text} maxLength={MAX_TEXT} onBlur={(e) => set({ default_text: e.target.value })} className={field} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Font")}</span>
              <select value={s.font} onChange={(e) => set({ font: e.target.value as CustomTextSlot["font"] })} className={field}>
                {TEXT_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </label>
            <div className="space-y-1">
              <span className="text-xs text-slate-500">{t("Made as")}</span>
              <div className="flex h-10 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label={t("Made as")}>
                {(["solid", "neon"] as const).map((g) => (
                  <button key={g} type="button" role="radio" aria-checked={s.geometry === g} onClick={() => set({ geometry: g })} className={seg(s.geometry === g)}>{t(g === "solid" ? "Solid letters" : "Neon tube")}</button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Letter height")} ({t("cm")})</span>
              <input type="number" min={1} max={60} step={0.5} defaultValue={cm(s.height)} onBlur={(e) => set({ height: Number(e.target.value) / 100 })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{s.geometry === "neon" ? t("Tube thickness") : t("Thickness")} ({t("mm")})</span>
              <input type="number" min={0.5} max={30} step={0.5} defaultValue={mm(s.thickness)} onBlur={(e) => set({ thickness: Number(e.target.value) / 1000 })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Max width")} ({t("cm")})</span>
              <input type="number" min={0} step={0.5} defaultValue={s.max_width ? cm(s.max_width) : ""} placeholder={t("The part's own")} onBlur={(e) => set({ max_width: Number(e.target.value) / 100 || null })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Max height")} ({t("cm")})</span>
              <input type="number" min={0} step={0.5} defaultValue={s.max_height ? cm(s.max_height) : ""} placeholder={t("The part's own")} onBlur={(e) => set({ max_height: Number(e.target.value) / 100 || null })} className={field} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Material")}</span>
              <select value={s.finish} onChange={(e) => set({ finish: e.target.value as CustomTextSlot["finish"] })} className={field}>
                {TEXT_FINISHES.map((f) => <option key={f.id} value={f.id}>{t(f.label)}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Colour")}</span>
              <input type="color" value={s.color ?? (s.geometry === "neon" ? NEON_COLOR : "#1f2937")} onChange={(e) => set({ color: e.target.value })} className="h-10 w-full cursor-pointer rounded-lg border border-slate-200 bg-white p-1" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-slate-500">{t("Placement anchor")}</span>
            <select value={s.anchor} onChange={(e) => set({ anchor: e.target.value as CustomTextSlot["anchor"] })} className={field}>
              {TEXT_ANCHORS.map((a) => <option key={a} value={a}>{t(ANCHOR_LABEL[a])}</option>)}
            </select>
          </label>
          {parts.length > 0 && (
            <fieldset className="space-y-1">
              <legend className="text-xs text-slate-500">{t("Its light parts (hidden with the original text)")}</legend>
              <div className="flex flex-wrap gap-1.5">
                {parts.map((p) => {
                  const on = s.lights.includes(p.id);
                  return (
                    <button key={p.id} type="button" aria-pressed={on} onClick={() => set({ lights: on ? s.lights.filter((x) => x !== p.id) : [...s.lights, p.id] })}
                      className={`h-8 rounded-full px-3 text-xs font-semibold transition ${on ? "bg-brand-navy text-white" : "border border-slate-200 bg-white text-slate-600"}`}>{p.name}</button>
                  );
                })}
              </div>
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}

const ANCHOR_LABEL: Record<CustomTextSlot["anchor"], string> = { center: "Centre", bottom: "Bottom", top: "Top", left: "Left", right: "Right" };
