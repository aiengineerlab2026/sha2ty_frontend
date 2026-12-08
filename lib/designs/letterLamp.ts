/** The personalised letter lamp: one big letter (the body), a name and small shapes cut through its front so the light
 * inside shows through them (like the wooden LED name lamps). Pure planning here (settings, decoration outlines, where
 * the cut-outs go and which fit); the 3D is built from it by letterLampGeometry.ts. Metres. */

import { area, fitsInside, type Loop, type Outline } from "./glyphs";
import type { TextFont, TextOrientation } from "./text";

export const DECORATIONS = ["star", "moon", "heart"] as const;
export type Decoration = (typeof DECORATIONS)[number];

export interface LetterLamp {
  /** The big letter (Arabic or Latin). */
  letter: string;
  /** Cut through the letter's front; may be empty. */
  name: string;
  font: TextFont;
  name_orientation: TextOrientation;
  width: number;
  height: number;
  depth: number;
  body_material: "wood" | "mdf" | "acrylic";
  body_color: string;
  decorations: Decoration[];
}

export const DEFAULT_LAMP: LetterLamp = {
  letter: "S",
  name: "Sara",
  font: "alexandria",
  name_orientation: "vertical",
  width: 0.2,
  height: 0.3,
  depth: 0.045,
  body_material: "wood",
  body_color: "#c8a27a",
  decorations: ["star", "moon", "heart"],
};

/** The front and back panels' thickness, and the smallest bridge left between a cut-out and the letter's edge. */
export const PANEL = 0.004;
export const MARGIN = 0.006;
/** The smallest cut-out worth making: a name at least 1.5 cm long, a decoration at least 1.2 cm across. */
export const MIN_NAME = 0.015;
export const MIN_DECORATION = 0.006;

const ring = (n: number, f: (t: number) => [number, number]): Loop => Array.from({ length: n }, (_, i) => f((i / n) * Math.PI * 2));

/** A decoration's outline, centred on (cx, cy), `r` its radius. Counter-clockwise. */
export function decorationOutline(kind: Decoration, cx: number, cy: number, r: number): Outline {
  let loop: Loop;
  if (kind === "star") {
    loop = ring(10, (t) => {
      const k = Math.round((t / (Math.PI * 2)) * 10) % 2 === 0 ? r : r * 0.45;
      return [cx + k * Math.sin(t), cy + k * Math.cos(t)];
    });
  } else if (kind === "heart") {
    // The classic parametric heart, scaled to fit r.
    loop = ring(48, (t) => [cx + (r / 17) * 16 * Math.sin(t) ** 3, cy + (r / 17) * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) + r * 0.1]);
  } else {
    // A crescent: the outer circle's arc on the left, the inner (offset) circle's arc back on the right.
    const outer = Array.from({ length: 33 }, (_, i) => {
      const t = Math.PI / 2 + (i / 32) * Math.PI;
      return [cx + r * Math.cos(t), cy + r * Math.sin(t)] as [number, number];
    });
    const inner = Array.from({ length: 33 }, (_, i) => {
      const t = (3 * Math.PI) / 2 - (i / 32) * Math.PI;
      return [cx - r * 0.35 + r * 0.8 * Math.cos(t), cy + r * 0.92 * Math.sin(t)] as [number, number];
    }).filter(([x]) => x < cx + r);
    loop = [...outer, ...inner];
  }
  return { outer: area(loop) > 0 ? loop : [...loop].reverse(), holes: [] };
}

const box = (o: Outline) => {
  const xs = o.outer.map((p) => p[0]), ys = o.outer.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
};
const move = (o: Outline, dx: number, dy: number, k = 1): Outline => ({
  outer: o.outer.map(([x, y]) => [x * k + dx, y * k + dy]),
  holes: o.holes.map((h) => h.map(([x, y]) => [x * k + dx, y * k + dy] as [number, number])),
});
/** Pulled in by the margin (scaled about its own centre): a cut-out must clear the edge by a bridge of material. */
const grown = (o: Outline, by: number): Outline => {
  const b = box(o);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const k = 1 + (2 * by) / Math.max(1e-6, Math.min(b.maxX - b.minX, b.maxY - b.minY));
  return { outer: o.outer.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]), holes: [] };
};

/** Where the name and the decorations are cut: the name centred in the letter's largest solid region, as large as
 * fits (scaled down in steps until every outline clears the edge by the margin); each decoration tried at a few spots
 * around the name, kept where it fits. What does not fit is left out and listed (never cut through an edge). */
export function placeCutouts(body: Outline[], name: Outline[], decorations: Decoration[]): { cuts: Outline[]; region: number; dropped: string[] } {
  if (!body.length) return { cuts: [], region: -1, dropped: [] };
  const region = body.reduce((best, o, i) => (area(o.outer) > area(body[best].outer) ? i : best), 0);
  const host = body[region];
  const hb = box(host);
  const cx = (hb.minX + hb.maxX) / 2, cy = (hb.minY + hb.maxY) / 2;
  const fits = (o: Outline) => fitsInside(grown(o, MARGIN), host);
  const cuts: Outline[] = [];
  const dropped: string[] = [];
  if (name.length) {
    const nb = name.map(box).reduce((a, b) => ({ minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY) }));
    const ncx = (nb.minX + nb.maxX) / 2, ncy = (nb.minY + nb.maxY) / 2;
    const start = Math.min((hb.maxX - hb.minX) * 0.6 / Math.max(1e-6, nb.maxX - nb.minX), (hb.maxY - hb.minY) * 0.6 / Math.max(1e-6, nb.maxY - nb.minY));
    let placed: Outline[] | null = null;
    const longest = Math.max(nb.maxX - nb.minX, nb.maxY - nb.minY);
    for (let k = start; k * longest >= MIN_NAME && !placed; k *= 0.85) {
      const tried = name.map((o) => move(move(o, -ncx, -ncy), cx, cy, k));
      if (tried.every(fits)) placed = tried;
    }
    if (placed) cuts.push(...placed);
    else dropped.push("name");
  }
  const r = Math.min(hb.maxX - hb.minX, hb.maxY - hb.minY) * 0.09;
  const spots: [number, number][] = [
    [cx, hb.maxY - r * 2.2], [cx, hb.minY + r * 2.2], [hb.minX + r * 2.2, cy], [hb.maxX - r * 2.2, cy],
    [hb.minX + r * 2.4, hb.maxY - r * 2.4], [hb.maxX - r * 2.4, hb.maxY - r * 2.4], [hb.minX + r * 2.4, hb.minY + r * 2.4], [hb.maxX - r * 2.4, hb.minY + r * 2.4],
  ];
  const clear = (o: Outline) => cuts.every((c) => {
    const a = box(o), b = box(c);
    return a.maxX + MARGIN < b.minX || b.maxX + MARGIN < a.minX || a.maxY + MARGIN < b.minY || b.maxY + MARGIN < a.minY;
  });
  for (const kind of decorations) {
    let done = false;
    if (r < MIN_DECORATION) {
      dropped.push(kind);
      continue;
    }
    for (const [x, y] of spots) {
      const d = decorationOutline(kind, x, y, r);
      if (fits(d) && clear(d)) {
        cuts.push(d);
        done = true;
        break;
      }
    }
    if (!done) dropped.push(kind);
  }
  return { cuts, region, dropped };
}

/** The lamp's parts and their sizes, for the vendor's report. */
export function lampSpec(lamp: LetterLamp) {
  return {
    letter: lamp.letter,
    name: lamp.name,
    name_orientation: lamp.name_orientation,
    size_cm: [lamp.width, lamp.height, lamp.depth].map((v) => Math.round(v * 1000) / 10),
    body: { material: lamp.body_material, color: lamp.body_color, panel_mm: PANEL * 1000 },
    decorations: lamp.decorations,
    components: ["Front panel (cut-outs)", "Back panel", "Diffuser", "LED light"],
  };
}
