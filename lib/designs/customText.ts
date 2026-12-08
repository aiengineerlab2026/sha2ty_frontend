/** Replaceable text: a part of a model that IS lettering (a name on a bed head, the word on a lamp) which the vendor
 * marks "Customisable text". Customers change what it says; the part's mesh is hidden and new letters are built in
 * its place, centred and fitted into the space the vendor allows, at the part's back face so they stay attached.
 *
 * The vendor's settings live on the part (components[].custom_text); the customer's text is an ordinary text element
 * (design.item.text_elements) with `replaces: true` on that part, so undo, saving, versions, export and the report
 * treat it like any other text. The catalogue model is never changed. */

import { Quaternion, Vector3 } from "three";
import { TEXT_FINISHES, TEXT_FONTS, TEXT_LIMITS, normalizeText, cleanText, type TextElement, type TextFinish, type TextFont } from "./text";

export const TEXT_ANCHORS = ["center", "bottom", "top", "left", "right"] as const;
export type TextAnchor = (typeof TEXT_ANCHORS)[number];
/** Solid letters (extruded), or a neon tube following one line through each letter. */
export type TextGeometry = "solid" | "neon";

export interface CustomTextSlot {
  default_text: string;
  font: TextFont;
  geometry: TextGeometry;
  /** Letter height and thickness (neon: the tube's diameter), metres. */
  height: number;
  thickness: number;
  finish: TextFinish;
  color: string | null;
  /** Light parts that belong to the original lettering (its LEDs, its glow): hidden with it. */
  lights: string[];
  anchor: TextAnchor;
  /** The space the new text may take (metres); null: the original part's own size. */
  max_width: number | null;
  max_height: number | null;
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const hex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);

/** The vendor's settings as saved, kept in range (null: not customisable). */
export function normalizeSlot(raw: unknown): CustomTextSlot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const space = (v: unknown) => (typeof v === "number" && v > 0 ? Math.min(10, v) : null);
  return {
    default_text: cleanText(typeof r.default_text === "string" ? r.default_text : "") || "Sha2ty",
    font: TEXT_FONTS.some((f) => f.id === r.font) ? (r.font as TextFont) : "alexandria",
    geometry: r.geometry === "neon" ? "neon" : "solid",
    height: clamp(r.height, TEXT_LIMITS.size[0], TEXT_LIMITS.size[1], 0.08),
    thickness: clamp(r.thickness, TEXT_LIMITS.depth[0], TEXT_LIMITS.depth[1], 0.006),
    finish: TEXT_FINISHES.some((f) => f.id === r.finish) ? (r.finish as TextFinish) : "match",
    color: hex(r.color),
    lights: Array.isArray(r.lights) ? r.lights.filter((x): x is string => typeof x === "string").slice(0, 50) : [],
    anchor: (TEXT_ANCHORS as readonly string[]).includes(r.anchor as string) ? (r.anchor as TextAnchor) : "center",
    max_width: space(r.max_width),
    max_height: space(r.max_height),
  };
}

export const replacementId = (partId: string) => `replace-${partId}`.slice(0, 64);

/** The customer's first text for a slot: the vendor's defaults (placed by `replacementPose` when built). */
export function replacementText(slot: CustomTextSlot, partId: string, patch: Partial<TextElement> = {}): TextElement {
  return normalizeText({
    id: replacementId(partId), target: partId, text: slot.default_text, font: slot.font, style: "raised", size: slot.height, depth: slot.thickness,
    finish: slot.finish, color: slot.color, ...patch, replaces: true, geometry: slot.geometry,
  });
}

type V3 = [number, number, number];
/** Where the lettering part sits, in its mesh's own space: its thinnest side is the one the letters stand out of. */
export type SlotFrame = {
  /** The back face's centre (letters stand on it), the outward normal, the reading "up" and "right" (unit, local). */
  back: V3; normal: V3; up: V3; right: V3;
  /** The part's size across and up, metres. */
  width: number; height: number;
};

/** The frame of a lettering part from its local box. `scale`: local units → metres per axis. `upLocal` / `frontLocal`:
 * the world's up and the model's front, in the part's local space (to tell which way the letters read and face). */
export function slotFrame(box: { min: V3; max: V3 }, scale: V3, upLocal: V3, frontLocal: V3): SlotFrame {
  const ext = [0, 1, 2].map((i) => (box.max[i] - box.min[i]) * scale[i]);
  const n = ext.indexOf(Math.min(...ext));
  const [a, b] = [0, 1, 2].filter((i) => i !== n);
  const u = Math.abs(upLocal[a]) >= Math.abs(upLocal[b]) ? a : b;
  const r = u === a ? b : a;
  const axis = (i: number, sign: number): V3 => [0, 1, 2].map((k) => (k === i ? sign : 0)) as V3;
  const nSign = (frontLocal[n] ?? 0) < 0 ? -1 : 1;
  const uSign = (upLocal[u] ?? 0) < 0 ? -1 : 1;
  const normal = axis(n, nSign), up = axis(u, uSign);
  const right = new Vector3(...up).cross(new Vector3(...normal)).toArray() as V3;
  const back = [0, 1, 2].map((i) => (i === n ? (nSign > 0 ? box.min[i] : box.max[i]) : (box.min[i] + box.max[i]) / 2)) as V3;
  return { back, normal, up, right, width: ext[r], height: ext[u] };
}

/** Where the new letters go (local position, normal and turn) and how much they shrink (≤ 1) to fit the space,
 * from their built size in metres. */
export function replacementPose(slot: CustomTextSlot, frame: SlotFrame, scale: V3, built: { width: number; height: number }) {
  const W = slot.max_width ?? frame.width, H = slot.max_height ?? frame.height;
  const k = Math.min(1, W / Math.max(1e-6, built.width), H / Math.max(1e-6, built.height));
  const w = built.width * k, h = built.height * k;
  const dx = slot.anchor === "left" ? -(W - w) / 2 : slot.anchor === "right" ? (W - w) / 2 : 0;
  const dy = slot.anchor === "bottom" ? -(H - h) / 2 : slot.anchor === "top" ? (H - h) / 2 : 0;
  const position = frame.back.map((v, i) => v + (frame.right[i] * dx + frame.up[i] * dy) / scale[i]) as V3;
  // The turn about the normal that makes the letters' up the part's up (placed() first turns +z onto the normal).
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...frame.normal));
  const yAfter = new Vector3(0, 1, 0).applyQuaternion(q);
  const up = new Vector3(...frame.up);
  const angle = Math.atan2(yAfter.clone().cross(up).dot(new Vector3(...frame.normal)), yAfter.dot(up));
  const rotation = (((Math.round((angle * 180) / Math.PI) % 360) + 360) % 360);
  return { position, normal: frame.normal, rotation, k, width: w, height: h };
}
