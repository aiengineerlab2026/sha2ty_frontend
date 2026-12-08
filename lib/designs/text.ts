/** Personalised text on a design (design.item.text_elements) and the product's lighting (design.item.lighting).
 * Pure: no DOM, no WebGL. Mirrors backend/app/schemas/design.py TextElement / Lighting. Metres and degrees. */

/** Wooden lettering, as a carpenter makes it:
 *   carved   sculpted letters with shaped (bevelled) edges, in relief on the surface
 *   raised   solid letters with straight sides, standing out from the surface
 *   incised  letters cut into the surface (a boolean subtraction from the part's wood) */
export const TEXT_STYLES = ["carved", "raised", "incised"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];
export type TextOrientation = "horizontal" | "vertical";
export type TextAlign = "start" | "center" | "end";
/** Styles saved before (engraved, printed, illuminated) read as their nearest wooden style. */
const LEGACY_STYLE: Record<string, TextStyle> = { engraved: "incised", printed: "raised", illuminated: "raised" };

/** The letters' wood: the part's own (its grain, texture and finish), or a finish of their own (raised and carved). */
export const TEXT_FINISHES = [
  { id: "match", label: "Same wood as the part", color: null, roughness: null, painted: false },
  { id: "walnut", label: "Walnut stain", color: "#5b3a22", roughness: 0.55, painted: false },
  { id: "oak", label: "Natural oak", color: "#c69c6d", roughness: 0.6, painted: false },
  { id: "ebony", label: "Dark ebony", color: "#2b1d14", roughness: 0.45, painted: false },
  { id: "white", label: "White paint", color: "#f4f1ea", roughness: 0.5, painted: true },
  { id: "gold", label: "Gold leaf", color: "#c9a34a", roughness: 0.3, painted: true },
] as const;
export type TextFinish = (typeof TEXT_FINISHES)[number]["id"];

/** Fonts offered for text (loaded by the app: next/font in app/layout.tsx, so they are ready when text is drawn). */
export const TEXT_FONTS = [
  { id: "alexandria", label: "Alexandria", family: "Alexandria", scripts: ["arabic", "latin"] },
  { id: "jakarta", label: "Plus Jakarta Sans", family: "Plus Jakarta Sans", scripts: ["latin"] },
  { id: "serif", label: "Serif", family: "Georgia", scripts: ["latin"] },
  { id: "naskh", label: "Naskh", family: "Noto Naskh Arabic", scripts: ["arabic"] },
] as const;
export type TextFont = (typeof TEXT_FONTS)[number]["id"];

/** One piece of text on one part: where it sits on that part (its own local space, so it follows the part when the
 * part moves, turns or is resized), what it says and how it is made. */
export interface TextElement {
  id: string;
  text: string;
  font: TextFont;
  style: TextStyle;
  orientation: TextOrientation;
  /** Where the text sits on its point: its start, centre or end there (in its reading direction). */
  align: TextAlign;
  /** The part it is on (a component id). */
  target: string;
  /** On the part's surface, in the part mesh's local coordinates. */
  position: [number, number, number];
  /** The surface's outward normal there (local, unit length). */
  normal: [number, number, number];
  /** Turned about the normal, degrees. */
  rotation: number;
  /** Letter height (one em), metres. */
  size: number;
  /** Raised and carved: how far it stands out; incised: how deep it is cut. Metres. */
  depth: number;
  /** Extra space between letters, in ems (0 = the font's own). */
  spacing: number;
  /** The letters' wood (raised and carved): the part's own, or a finish of their own. Incised: always the part's. */
  finish: TextFinish;
  /** A colour of the customer's own: it tints raised and carved letters (the wood's grain still shows; paint and gold
   * take it fully) and fills an incision with paint. None: the wood or finish as it is. */
  color?: string | null;
  /** The text's measured size on the part (metres), filled in by the editor when it is built. */
  width?: number;
  height?: number;
  /** Where it is on the part, measured from the part's left and bottom edges to the text's centre (metres), and the
   * wood's thickness under it: filled in by the editor, for the vendor's drawing. */
  placement?: { from_left: number; from_bottom: number; thickness: number | null };
  /** Incised text: "geometry" when the cut was made in the part's mesh (a boolean subtraction that checked out),
   * "visual" when only drawn as a recess (the part's mesh could not be cut: the vendor confirms how it is made). */
  incision?: "geometry" | "visual";
  /** The text that replaces its part (a part the vendor marked "Customisable text", lib/designs/customText.ts): the
   * part is hidden and these letters are fitted into its space. Its pose and size come from the part, not the click. */
  replaces?: boolean;
  /** Replacing text: solid letters, or a neon tube along one line through each letter. */
  geometry?: "solid" | "neon";
}

/** The product's light (lamps and illuminated text): the preview switch and the requested light. */
export interface Lighting {
  on: boolean;
  color: string;
  /** 0–1. */
  intensity: number;
  /** Colour temperature asked for, when white (Kelvin). */
  kelvin?: number | null;
}

export const DEFAULT_LIGHTING: Lighting = { on: true, color: "#ffd59a", intensity: 0.8, kelvin: 3000 };
export const MAX_TEXT = 60;
export const TEXT_LIMITS = { size: [0.01, 0.6], depth: [0.0005, 0.03], spacing: [-0.2, 1] } as const;

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
// Bidi controls and other invisible formatting a paste can carry: they would reorder or hide letters on the product.
const CONTROLS = /[‎‏‪-‮⁦-⁩؜﻿]/g;

/** The text as it may be made: no bidi controls or line breaks, single spaces, at most MAX_TEXT characters. Zero-width
 * joiners stay (they shape Arabic on purpose). */
export function cleanText(text: string): string {
  return [...text.replace(CONTROLS, "").replace(/\s+/g, " ").trim()].slice(0, MAX_TEXT).join("");
}

/** The reading direction of the text, from its first strong letter (Arabic, Hebrew… right to left). */
export function textDirection(text: string): "rtl" | "ltr" {
  for (const ch of text) {
    if (/[֐-ࣿיִ-﷿ﹰ-ﻼ]/.test(ch)) return "rtl";
    if (/\p{L}/u.test(ch)) return "ltr";
  }
  return "ltr";
}

/** What is drawn on each line. Horizontal: the whole text on one line (the browser shapes it: Arabic letters joined,
 * right to left, Latin words inside it left to right). Vertical: one letter per line, top to bottom, in reading order;
 * a letter keeps its marks (harakat, shadda) and an emoji keeps its parts (grapheme clusters, never code units), and
 * spaces are left out. Vertical Arabic letters stand in their own (isolated) forms, as on stacked-letter signs. */
export function textLines(text: string, orientation: TextOrientation): string[] {
  const clean = cleanText(text);
  if (!clean) return [];
  if (orientation === "horizontal") return [clean];
  return graphemes(clean).filter((g) => g.trim());
}

export function graphemes(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
  // Without Intl.Segmenter: marks stay with the letter before them.
  return text.match(/\P{M}\p{M}*/gu) ?? [];
}

/** A text element as it may be saved: everything in range, unknown values replaced by the defaults. */
export function normalizeText(e: Omit<Partial<TextElement>, "style"> & { id: string; target: string; engraving?: string; style?: string }): TextElement {
  const raw = e.style ?? "";
  const named = (TEXT_STYLES as readonly string[]).includes(raw) ? (raw as TextStyle) : LEGACY_STYLE[raw] ?? "raised";
  const style = e.replaces && named === "incised" ? "raised" : named; // replacing letters stand where the part was
  const font = TEXT_FONTS.some((f) => f.id === e.font) ? (e.font as TextFont) : "alexandria";
  const n = e.normal && Math.hypot(...e.normal) > 1e-6 ? e.normal.map((v) => v / Math.hypot(...e.normal!)) as [number, number, number] : [0, 0, 1] as [number, number, number];
  const finish = style === "incised" ? "match" : TEXT_FINISHES.some((f) => f.id === e.finish) ? (e.finish as TextFinish) : "match";
  const cut = e.incision ?? (e.engraving === "geometry" ? "geometry" : undefined);
  return {
    id: e.id,
    text: cleanText(e.text ?? ""),
    font,
    style,
    orientation: e.orientation === "vertical" ? "vertical" : "horizontal",
    align: e.align === "start" || e.align === "end" ? e.align : "center",
    target: e.target,
    position: (e.position ?? [0, 0, 0]).map((v) => (Number.isFinite(v) ? v : 0)) as [number, number, number],
    normal: n,
    rotation: Number.isFinite(e.rotation) ? (((e.rotation! % 360) + 360) % 360) : 0,
    size: clamp(e.size ?? 0.05, TEXT_LIMITS.size),
    depth: clamp(e.depth ?? 0.003, TEXT_LIMITS.depth),
    spacing: clamp(e.spacing ?? 0, TEXT_LIMITS.spacing),
    finish,
    ...(typeof e.color === "string" && /^#[0-9a-f]{6}$/i.test(e.color) ? { color: e.color.toLowerCase() } : {}),
    ...(e.width && e.height ? { width: e.width, height: e.height } : {}),
    ...(e.placement ? { placement: e.placement } : {}),
    ...(style === "incised" ? { incision: cut === "geometry" ? "geometry" : "visual" } : {}),
    ...(e.replaces ? { replaces: true, geometry: e.geometry === "neon" ? "neon" : "solid" } : {}),
  };
}

/** Texts whose part is gone (removed, or a new 3D file without it): kept aside, not lost, and listed to the customer. */
export function splitOrphans(texts: TextElement[], parts: Set<string>) {
  return { placed: texts.filter((e) => parts.has(e.target)), orphans: texts.filter((e) => !parts.has(e.target)) };
}

/** A copy beside the original (a little along the surface), with a new id. */
export function duplicateText(e: TextElement, id: string): TextElement {
  const [nx, ny, nz] = e.normal;
  // Any direction along the surface: across the normal, preferring "down" in the part's space.
  const down: [number, number, number] = Math.abs(ny) > 0.9 ? [0, 0, 1] : [0, -1, 0];
  const dot = down[0] * nx + down[1] * ny + down[2] * nz;
  const along = [down[0] - dot * nx, down[1] - dot * ny, down[2] - dot * nz];
  const len = Math.hypot(...along) || 1;
  const step = e.size * 1.4;
  return { ...e, id, position: [e.position[0] + (along[0] / len) * step, e.position[1] + (along[1] / len) * step, e.position[2] + (along[2] / len) * step] };
}

/** How the text reads in the vendor's report (millimetres). */
export function textSpec(e: TextElement, partName: string) {
  const mm = (v: number | null | undefined) => (v == null ? null : Math.round(v * 10000) / 10);
  return {
    text: e.text,
    direction: textDirection(e.text),
    font: TEXT_FONTS.find((f) => f.id === e.font)?.label ?? e.font,
    orientation: e.orientation,
    align: e.align,
    style: e.style,
    part: partName,
    letter_height_mm: mm(e.size),
    width_mm: mm(e.width),
    height_mm: mm(e.height),
    depth_mm: mm(e.depth),
    finish: TEXT_FINISHES.find((f) => f.id === e.finish)?.label ?? e.finish,
    color: e.color ?? null,
    from_left_mm: mm(e.placement?.from_left),
    from_bottom_mm: mm(e.placement?.from_bottom),
    thickness_mm: mm(e.placement?.thickness),
    rotation: e.rotation,
    incision: e.incision ?? null,
    replaces: e.replaces ? partName : null,
    geometry: e.replaces ? e.geometry ?? "solid" : null,
  };
}

/** What may be wrong with a text where it is (the editor measures the part and the text): it must stay on its
 * surface, keep clear of the other texts on that part, and an incision must leave wood under it. */
export type TextIssue = "outside" | "overlap" | "too_deep";
export function textIssues(e: TextElement, fit: { inside: boolean; overlaps: boolean; thickness: number | null }): TextIssue[] {
  const out: TextIssue[] = [];
  if (!fit.inside) out.push("outside");
  if (fit.overlaps) out.push("overlap");
  if (e.style === "incised" && fit.thickness != null && e.depth > maxIncision(fit.thickness)) out.push("too_deep");
  return out;
}
/** The deepest incision a board allows: at least 3 mm of wood (or a third of it) stays under the letters. */
export const maxIncision = (thickness: number) => Math.max(0, thickness - Math.max(0.003, thickness / 3));
