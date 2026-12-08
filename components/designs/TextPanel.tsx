"use client";

import { useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, Check, Copy, Lightbulb, Move, MousePointerClick, Moon, Plus, Trash2, Type } from "lucide-react";
import { useT } from "@/lib/i18n";
import { ColorPicker } from "@/components/vendor/ColorPicker";
import { cleanText, MAX_TEXT, TEXT_FINISHES, TEXT_FONTS, TEXT_LIMITS, textDirection, type Lighting, type TextElement, type TextIssue, type TextStyle } from "@/lib/designs/text";

/** Each style drawn as a cross-section of the board and its letter, so the difference shows at a glance. */
const STYLES: { id: TextStyle; label: string; hint: string; art: React.ReactNode }[] = [
  {
    id: "carved", label: "Carved", hint: "Sculpted letters with shaped edges",
    art: <path d="M4 22h40M14 22c0-7 3-11 10-11s10 4 10 11" fill="#c69c6d" stroke="#7a5230" strokeWidth="1.5" />,
  },
  {
    id: "raised", label: "Raised", hint: "Solid letters standing out",
    art: <path d="M4 22h40M15 22V11h18v11" fill="#c69c6d" stroke="#7a5230" strokeWidth="1.5" />,
  },
  {
    id: "incised", label: "Incised", hint: "Cut into the wood",
    art: <path d="M4 14h11v8h18v-8h11" fill="none" stroke="#7a5230" strokeWidth="1.5" />,
  },
];

export type TextDraft = Pick<TextElement, "text" | "font" | "style" | "orientation" | "align" | "size" | "depth" | "spacing" | "finish" | "color">;
export const NEW_TEXT: TextDraft = { text: "", font: "alexandria", style: "raised", orientation: "horizontal", align: "center", size: 0.05, depth: 0.004, spacing: 0, finish: "match", color: null };

/** Named colours for lettering: wood tones, paints and metals. */
export const SWATCHES: [string, string][] = [
  ["#1f2937", "Charcoal"], ["#000000", "Black"], ["#f4f1ea", "Off-white"], ["#ffffff", "White"], ["#8b1e1e", "Burgundy"], ["#c2410c", "Terracotta"],
  ["#1e3a8a", "Navy"], ["#0f766e", "Teal"], ["#3f6212", "Olive"], ["#c9a34a", "Gold"], ["#a8a29e", "Silver grey"], ["#5b3a22", "Walnut"],
];

const ISSUE: Record<TextIssue, string> = {
  outside: "It goes past the edge of this surface. Make it smaller or move it.",
  overlap: "It overlaps another text on this part. Move one of them.",
  too_deep: "Too deep for this wood: the cut was made shallower so wood stays under the letters.",
};

const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";
const seg = (on: boolean) => `flex-1 inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold transition ${on ? "bg-white text-brand-navy shadow-sm" : "text-slate-500 hover:text-brand-navy"}`;

/** Personalised wooden text: write it, pick its style, click where it goes on the model, then shape it. Each text keeps
 * to its part; a click on a text on the model selects it here. */
export function TextPanel({
  texts, selected, pending, placing, moving, orphans, problems, partName, onSelect, onStart, onConfirm, onMove, onCancel, onChange, onDuplicate, onDelete, onPreviewColor,
}: {
  /** The text just added, not confirmed yet (Confirm keeps it, Cancel removes it). */
  pending: string | null;
  onConfirm: () => void;
  texts: TextElement[];
  selected: string | null;
  /** A new text waiting for a click on the model, or an existing one being moved. */
  placing: TextDraft | null;
  moving: boolean;
  /** Texts whose part is gone (removed, or a new 3D file): kept, not shown. */
  orphans: number;
  /** What is wrong with each text where it is (measured by the viewer). */
  problems: Record<string, TextIssue[]>;
  partName: (id: string) => string;
  onSelect: (id: string | null) => void;
  onStart: (draft: TextDraft) => void;
  onMove: (id: string) => void;
  onCancel: () => void;
  onChange: (id: string, patch: Partial<TextElement>) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  /** While a colour is dragged in the palette: tint the letters on the model, before the colour is kept. */
  onPreviewColor: (id: string, hex: string) => void;
}) {
  const t = useT();
  const [palette, setPalette] = useState(false); // the colour palette, open under the colour
  const current = texts.find((e) => e.id === selected) ?? null;
  const shown: TextDraft = current ?? NEW_TEXT;
  const set = (patch: Partial<TextDraft>) => current && onChange(current.id, patch);
  const mm = (v: number) => Math.round(v * 10000) / 10;
  const cm = (v: number) => Math.round(v * 1000) / 10;

  if (placing || moving) {
    return (
      <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
        <p className="flex items-start gap-2 font-semibold"><MousePointerClick className="mt-0.5 size-4 shrink-0" aria-hidden />
          {moving ? t("Click the surface where this text should go.") : t("Click the wooden surface where “{text}” goes.", { text: placing!.text })}
        </p>
        <p className="text-xs">{t("It sticks to that part and follows it when the part moves or is resized.")}</p>
        <button type="button" onClick={onCancel} className="h-9 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold">{t("Cancel")}</button>
      </div>
    );
  }

  const issues = current ? problems[current.id] ?? [] : [];
  return (
    <div className="space-y-4 text-sm">
      {texts.length > 0 && (
        <ul className="space-y-1.5">
          {texts.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => onSelect(e.id === selected ? null : e.id)} aria-pressed={e.id === selected}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start transition ${e.id === selected ? "bg-brand-navy text-white" : "bg-slate-50 hover:bg-slate-100"}`}>
                <span dir={textDirection(e.text)} className="truncate font-semibold">{e.text}</span>
                <span className={`flex shrink-0 items-center gap-1.5 text-xs ${e.id === selected ? "text-white/70" : "text-slate-500"}`}>
                  {(problems[e.id] ?? []).some((p) => p !== "too_deep") && <span className="size-2 rounded-full bg-red-500" aria-label={t("Needs attention")} />}
                  {t(STYLES.find((s) => s.id === e.style)!.label)} · {partName(e.target)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!pending && (
        // Any number of texts, on one part or several: each starts on the model at once, ready to type.
        <button type="button" onClick={() => { setPalette(false); onStart({ ...NEW_TEXT, text: t("Your text") }); }}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-amber text-sm font-semibold text-brand-navy transition hover:bg-[#e8952a]">
          <Plus className="size-4" aria-hidden />{texts.length ? t("Add another text") : t("Add text")}
        </button>
      )}
      {orphans > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{t("{n} texts are on parts that are no longer in the model. They are kept and come back if the part does.", { n: orphans })}</p>}

      {current && (
      <div className="space-y-3 rounded-xl border border-slate-200 p-3">
        <p className="flex items-center gap-2 font-semibold text-brand-navy"><Type className="size-4" aria-hidden />{pending === current.id ? t("New text") : t("Edit text")}</p>
        {pending === current.id && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{t("Type your text: it changes on the model as you write. Click another surface to put it there, or drag it.")}</p>}
        <label className="block space-y-1">
          <span className="text-xs text-slate-500">{t("Text (Arabic or English)")}</span>
          <input key={current.id} dir="auto" value={shown.text} maxLength={MAX_TEXT} autoFocus={pending === current.id} onFocus={(e) => pending === current.id && e.currentTarget.select()}
            onChange={(e) => set({ text: e.target.value || " " })} onBlur={(e) => set({ text: cleanText(e.target.value) || t("Your text") })} placeholder={t("e.g. Sara or سارة")} className={field} />
        </label>
        {/* The style, as cards with a cross-section of each. */}
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t("Style")}>
          {STYLES.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={shown.style === s.id} title={t(s.hint)} onClick={() => set({ style: s.id })}
              className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-xs transition ${shown.style === s.id ? "border-brand-amber bg-amber-50 font-semibold text-brand-navy ring-2 ring-brand-amber/30" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>
              <svg viewBox="0 0 48 28" className="h-7 w-12" aria-hidden><rect x="4" y="22" width="40" height="5" fill="#e6cfae" />{s.art}</svg>
              {t(s.label)}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">{t(STYLES.find((s) => s.id === shown.style)!.hint)}</p>
        <p className="text-xs text-slate-500">{t("On the model: drag the text to move it, the round handle to resize it, the top handle to turn it.")}</p>
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
          <label htmlFor="text-size" className="text-xs text-slate-500">{t("Letter height")}</label>
          <span className="flex items-center gap-2"><input id="text-size" type="range" min={TEXT_LIMITS.size[0]} max={0.3} step={0.005} value={shown.size} onChange={(e) => set({ size: Number(e.target.value) })} className="w-full accent-brand-amber" /><span className="w-14 text-end text-xs tabular-nums">{cm(shown.size)} {t("cm")}</span></span>
          <label htmlFor="text-depth" className="text-xs text-slate-500">{shown.style === "incised" ? t("Depth") : t("Thickness")}</label>
          <span className="flex items-center gap-2"><input id="text-depth" type="range" min={0.001} max={0.015} step={0.0005} value={shown.depth} onChange={(e) => set({ depth: Number(e.target.value) })} className="w-full accent-brand-amber" /><span className="w-14 text-end text-xs tabular-nums">{mm(shown.depth)} {t("mm")}</span></span>
          {/* The colour: a tint over the wood (raised and carved) or the paint in an incision; none keeps the wood. */}
          <span className="text-xs text-slate-500">{shown.style === "incised" ? t("Paint in the letters") : t("Colour")}</span>
          <span className="flex items-center gap-2">
            <button type="button" aria-pressed={!shown.color} onClick={() => { set({ color: null }); setPalette(false); }} title={t("No colour: the wood as it is")}
              className={`h-9 rounded-lg px-3 text-xs font-semibold ring-1 transition ${!shown.color ? "bg-amber-50 text-brand-navy ring-brand-navy" : "bg-white text-slate-500 ring-slate-200"}`}>{t("None")}</button>
            <button type="button" aria-expanded={palette} onClick={() => setPalette((v) => !v)}
              className={`flex h-9 items-center gap-2 rounded-lg px-2.5 text-xs font-semibold ring-1 transition ${palette || shown.color ? "ring-brand-navy" : "ring-slate-200"}`}>
              <span className="size-5 rounded-md ring-1 ring-black/10" style={{ background: shown.color ?? "repeating-linear-gradient(45deg,#e5e7eb 0 3px,#fff 3px 6px)" }} aria-hidden />
              <span dir="ltr" className="tabular-nums">{shown.color ?? t("Choose a colour")}</span>
            </button>
          </span>
        </div>
        {/* The full palette: any colour, with named swatches; the letters change as the colour is dragged. */}
        {palette && (
          <div className="rounded-xl border border-slate-200 p-2">
            <ColorPicker value={shown.color ?? "#1f2937"} swatches={SWATCHES}
              onInput={(hex) => (current ? onPreviewColor(current.id, hex) : undefined)}
              onCommit={(hex) => set({ color: hex })} />
          </div>
        )}
        {/* Advanced: only when asked for. */}
        <details className="group">
          <summary className="cursor-pointer list-none text-xs font-semibold text-brand-navy [&::-webkit-details-marker]:hidden">{t("More settings")}</summary>
          <div className="mt-2 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs text-slate-500">{t("Font")}</span>
                <select value={shown.font} onChange={(e) => set({ font: e.target.value as TextElement["font"] })} className={field}>
                  {TEXT_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
              <div className="space-y-1">
                <span className="text-xs text-slate-500">{t("Direction")}</span>
                <div className="flex h-10 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label={t("Direction")}>
                  {(["horizontal", "vertical"] as const).map((o) => (
                    <button key={o} type="button" role="radio" aria-checked={shown.orientation === o} onClick={() => set({ orientation: o })} className={seg(shown.orientation === o)}>{t(o === "horizontal" ? "Across" : "Stacked")}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-slate-500">{t("Alignment")}</span>
              <div className="flex h-10 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label={t("Alignment")}>
                {([["start", AlignRight, "Start"], ["center", AlignCenter, "Centre"], ["end", AlignLeft, "End"]] as const).map(([a, Icon, label]) => (
                  <button key={a} type="button" role="radio" aria-checked={shown.align === a} onClick={() => set({ align: a })} className={seg(shown.align === a)}><Icon className="size-3.5 ltr:-scale-x-100" aria-hidden />{t(label)}</button>
                ))}
              </div>
            </div>
            {shown.style !== "incised" && (
              <label className="block space-y-1">
                <span className="text-xs text-slate-500">{t("Wood of the letters")}</span>
                <select value={shown.finish} onChange={(e) => set({ finish: e.target.value as TextElement["finish"] })} className={field}>
                  {TEXT_FINISHES.map((f) => <option key={f.id} value={f.id}>{t(f.label)}</option>)}
                </select>
              </label>
            )}
            <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
              <label htmlFor="text-spacing" className="text-xs text-slate-500">{t("Letter spacing")}</label>
              <input id="text-spacing" type="range" min={TEXT_LIMITS.spacing[0]} max={0.6} step={0.02} value={shown.spacing} onChange={(e) => set({ spacing: Number(e.target.value) })} className="w-full accent-brand-amber" />
              {current && (
                <>
                  <label htmlFor="text-turn" className="text-xs text-slate-500">{t("Rotation")}</label>
                  <span className="flex items-center gap-2"><input id="text-turn" type="range" min={0} max={359} step={1} value={current.rotation} onChange={(e) => onChange(current.id, { rotation: Number(e.target.value) })} className="w-full accent-brand-amber" /><span className="w-14 text-end text-xs tabular-nums">{Math.round(current.rotation)}°</span></span>
                </>
              )}
            </div>
          </div>
        </details>
        {current?.width && current.placement && (
          <p className="text-xs tabular-nums text-slate-500">
            {t("On the part: {w} × {h} cm, {x} cm from the left, {y} cm from the bottom", { w: cm(current.width), h: cm(current.height ?? 0), x: cm(current.placement.from_left), y: cm(current.placement.from_bottom) })}
            {current.placement.thickness ? ` · ${t("wood {n} mm thick", { n: mm(current.placement.thickness) })}` : ""}
          </p>
        )}
        {issues.map((p) => <p key={p} role="alert" className={`rounded-lg px-3 py-2 text-xs ${p === "too_deep" ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-700"}`}>{t(ISSUE[p])}</p>)}
        {current?.style === "incised" && current.incision === "visual" && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{t("Shown as a preview: this part's 3D shape could not be cut exactly. The vendor confirms how the incision is made.")}</p>
        )}
        {pending === current.id ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onCancel} className="h-10 rounded-lg border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancel")}</button>
            <button type="button" onClick={onConfirm} disabled={!cleanText(current.text)} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-brand-navy text-sm font-semibold text-white disabled:opacity-50"><Check className="size-4" aria-hidden />{t("Confirm")}</button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onMove(current.id)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-brand-navy hover:bg-slate-50"><Move className="size-3.5" aria-hidden />{t("Change surface")}</button>
            <button type="button" onClick={() => onDuplicate(current.id)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-brand-navy hover:bg-slate-50"><Copy className="size-3.5" aria-hidden />{t("Duplicate")}</button>
            <button type="button" onClick={() => onDelete(current.id)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-600 hover:bg-red-50"><Trash2 className="size-3.5" aria-hidden />{t("Delete")}</button>
            <button type="button" onClick={() => onSelect(null)} className="ms-auto h-9 rounded-lg bg-brand-navy px-4 text-xs font-semibold text-white">{t("Done")}</button>
          </div>
        )}
      </div>
      )}
    </div>
  );
}

/** The product's light (lamps): switch it on and off, its colour and brightness, and a dark room to see it glow. */
export function LightingPanel({ lighting, dark, onChange, onDark }: { lighting: Lighting; dark: boolean; onChange: (patch: Partial<Lighting>) => void; onDark: (dark: boolean) => void }) {
  const t = useT();
  const warm = [["#ffd59a", 2700], ["#ffe8c4", 3000], ["#fff4e5", 4000], ["#f4f8ff", 6000]] as const;
  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={lighting.on} onClick={() => onChange({ on: !lighting.on })} className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition ${lighting.on ? "bg-brand-amber text-brand-navy" : "border border-slate-200 text-slate-600"}`}>
          <Lightbulb className="size-4" aria-hidden />{lighting.on ? t("Light on") : t("Light off")}
        </button>
        <button type="button" aria-pressed={dark} onClick={() => onDark(!dark)} className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition ${dark ? "bg-brand-navy text-white" : "border border-slate-200 text-slate-600"}`}>
          <Moon className="size-4" aria-hidden />{t("Dark room")}
        </button>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-slate-500">{t("Light colour")}</span>
        <div className="flex flex-wrap items-center gap-2">
          {warm.map(([c, k]) => (
            <button key={c} type="button" aria-pressed={lighting.color === c} onClick={() => onChange({ color: c, kelvin: k })} title={`${k} K`} className={`size-9 rounded-full ring-2 transition ${lighting.color === c ? "ring-brand-navy" : "ring-slate-200"}`} style={{ background: c }}><span className="sr-only">{k} K</span></button>
          ))}
          <input type="color" value={lighting.color} onChange={(e) => onChange({ color: e.target.value, kelvin: null })} aria-label={t("Other colour")} className="h-9 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1" />
        </div>
      </div>
      <label className="block space-y-1.5">
        <span className="text-xs text-slate-500">{t("Brightness")}</span>
        <input type="range" min={0} max={1} step={0.05} value={lighting.intensity} onChange={(e) => onChange({ intensity: Number(e.target.value) })} className="w-full accent-brand-amber" />
      </label>
      <p className="text-xs leading-relaxed text-slate-500">{t("A preview of the light. The vendor confirms the LEDs, power supply and how it is made.")}</p>
    </div>
  );
}
