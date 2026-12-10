/** "Fit into my room": one room picked out of a converted floor plan (or typed in), and a room set's furniture moved
 * into it as one arrangement. Pure functions: the planner builds the walls (createRoomFromDimensions) and checks the
 * result (localWarnings). Furniture is never resized and never dropped: what does not fit is flagged where it lands. */

import { footprintCorners, insidePolygon, rotateY } from "./placementValidation";
import type { PlacedItem, PlacedRug, PlanGeometry, PlanRoom, Vec2 } from "./types";

export type Opening = { id: string; kind: string; start: Vec2; end: Vec2; thickness?: number; length?: number };

export function polygonArea(polygon: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    sum += x1 * z2 - x2 * z1;
  }
  return Math.abs(sum) / 2;
}

export function bounds(points: Vec2[]) {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  const minX = Math.min(...xs), minZ = Math.min(...zs), maxX = Math.max(...xs), maxZ = Math.max(...zs);
  return { minX, minZ, maxX, maxZ, width: maxX - minX, depth: maxZ - minZ };
}

/** What the customer reads when picking a room: its name, outer size and floor area (m, m²). */
export type SizeSource = "printed dimensions" | "printed area" | "measured";

/** The room's real size and where it comes from: W × L printed on the plan; else a printed floor area, the outline
 * scaled to it (shape kept, sides calculated); else the outline as drawn at the plan's scale. `fill` = outline area ÷
 * its bounding box, so area = width × length × fill for any shape. */
export function roomSummary(room: Pick<PlanRoom, "name" | "polygon" | "dimensions">) {
  const box = bounds(room.polygon);
  const own = polygonArea(room.polygon);
  const fill = own / Math.max(1e-9, box.width * box.depth);
  const printed = room.dimensions?.printed;
  const printedArea = room.dimensions?.printed_area;
  let width = box.width, depth = box.depth, source: SizeSource = "measured";
  if (printed && printed[0] > 0 && printed[1] > 0) {
    [width, depth] = printed;
    source = "printed dimensions";
  } else if (printedArea && printedArea > 0 && own > 0) {
    const k = Math.sqrt(printedArea / own);
    width = box.width * k;
    depth = box.depth * k;
    source = "printed area";
  }
  const area = source === "printed area" ? printedArea! : width * depth * fill;
  return { name: room.name, width: round(width), depth: round(depth), area: round(area), fill, source, printedArea: printedArea && printedArea > 0 ? printedArea : null };
}

/** One of width, length or area corrected: the others follow. `keep` keeps the room's proportions for a side;
 * an area always scales both sides alike (the shape never changes). */
export function linkedSize(current: { width: number; depth: number }, fill: number, field: "width" | "depth" | "area", value: number, keep = true) {
  let { width, depth } = current;
  if (field === "width") {
    depth = keep && width > 0 ? (depth * value) / width : depth;
    width = value;
  } else if (field === "depth") {
    width = keep && depth > 0 ? (width * value) / depth : width;
    depth = value;
  } else {
    const k = Math.sqrt(value / Math.max(1e-9, width * depth * fill));
    width *= k;
    depth *= k;
  }
  return { width: round(width), depth: round(depth), area: round(field === "area" ? value : width * depth * fill) };
}

/** The outline grown (or shrunk, d < 0) by `d` on every side, corners mitred: walls built on the grown outline's
 * centre line leave the room's own floor at its real size. Works for any simple polygon without spikes (plans). */
export function offsetPolygon(polygon: Vec2[], d: number): Vec2[] {
  const n = polygon.length;
  const sign = signedArea(polygon) > 0 ? 1 : -1; // outward normal side depends on the winding
  return polygon.map((p, i) => {
    const prev = polygon[(i - 1 + n) % n];
    const next = polygon[(i + 1) % n];
    const n1 = normal(prev, p, sign);
    const n2 = normal(p, next, sign);
    const bis: Vec2 = [n1[0] + n2[0], n1[1] + n2[1]];
    const len = Math.hypot(bis[0], bis[1]);
    if (len < 1e-9) return [p[0] + n1[0] * d, p[1] + n1[1] * d];
    const cos = (bis[0] * n1[0] + bis[1] * n1[1]) / len; // cos of half the turn: the mitre length is d / cos
    const k = d / Math.max(cos, 0.2) / len;
    return [round(p[0] + bis[0] * k, 4), round(p[1] + bis[1] * k, 4)];
  });
}

/** One room of a converted plan as its own room: the outline scaled to the corrected size (when the customer typed
 * one), moved so its corner is at 0,0, and the doors and windows lying on its outline carried over. */
export function extractRoom(geometry: PlanGeometry, roomId: string, size?: { width: number; depth: number }) {
  const room = geometry.rooms.find((r) => r.id === roomId);
  if (!room) throw new Error("That room is not in the plan.");
  const box = bounds(room.polygon);
  const sx = size && box.width > 0 ? size.width / box.width : 1;
  const sz = size && box.depth > 0 ? size.depth / box.depth : 1;
  const local = (p: Vec2): Vec2 => [round((p[0] - box.minX) * sx, 4), round((p[1] - box.minZ) * sz, 4)];
  const thickness = geometry.wall_thickness || 0.12;
  const tolerance = thickness + 0.25;
  const onOutline = (o: Opening) => [o.start, o.end].every((p) => distanceToOutline(p, room.polygon) <= tolerance);
  const carry = (list: unknown[] | undefined) =>
    ((list ?? []) as Opening[]).filter((o) => o && Array.isArray(o.start) && Array.isArray(o.end) && onOutline(o)).map((o) => {
      const start = local(o.start), end = local(o.end);
      return { ...o, start, end, length: round(Math.hypot(end[0] - start[0], end[1] - start[1]), 4) };
    });
  return {
    name: room.name,
    polygon: room.polygon.map(local),
    doors: carry(geometry.doors),
    windows: carry(geometry.windows),
    openings: carry(geometry.openings),
  };
}

/** A plan outline without its jitter: points closer than `min` metres merged and points on a straight run dropped
 * (an outline traced from a drawing has centimetre steps that would each become a wall). */
export function cleanOutline(polygon: Vec2[], min = 0.05): Vec2[] {
  let pts = polygon.filter((p, i) => Math.hypot(p[0] - polygon[(i + 1) % polygon.length][0], p[1] - polygon[(i + 1) % polygon.length][1]) >= min);
  for (let changed = true; changed && pts.length > 3; ) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const span = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (Math.abs(cross) / span < 0.02) { // b is within 2 cm of the line a→c
        pts = pts.filter((_, k) => k !== i);
        changed = true;
      }
    }
  }
  return pts.length >= 3 ? pts : polygon;
}

/** The wall thickness the room builder accepts for this outline (each wall under half its shortest side): the walls
 * only show as a low kerb around a room set, so a thinner one never blocks building the room. */
export function wallFor(polygon: Vec2[], wanted: number): number {
  const sides = polygon.map((p, i) => Math.hypot(p[0] - polygon[(i + 1) % polygon.length][0], p[1] - polygon[(i + 1) % polygon.length][1]));
  return Math.max(0.01, Math.min(wanted, Math.min(...sides) * 0.4));
}

type Piece = { x: number; z: number; rotation: number };

/** Every placed item and carpet of the arrangement moved as one rigid group into `target` (a floor outline): turned
 * by a quarter turn when that fits better, then centred. Sizes, heights, mounts and edits are never touched. `score`
 * counts the problems of a candidate (fewer is better); ties keep the original orientation. */
export function fitArrangement(
  items: PlacedItem[],
  rugs: PlacedRug[],
  target: Vec2[],
  score: (items: PlacedItem[], rugs: PlacedRug[]) => number = (list) => outsideCount(list, target),
): { items: PlacedItem[]; rugs: PlacedRug[]; turn: number } {
  if (!items.length && !rugs.length) return { items, rugs, turn: 0 };
  const corners: Vec2[] = [
    ...items.flatMap((i) => footprintCorners(i).map((c) => [c.x, c.z] as Vec2)),
    ...rugs.flatMap((r) => rugCorners(r)),
  ];
  const from = bounds(corners);
  const centre = { x: (from.minX + from.maxX) / 2, z: (from.minZ + from.maxZ) / 2 };
  const goal = interiorCentre(target);
  let best: { items: PlacedItem[]; rugs: PlacedRug[]; turn: number; score: number } | null = null;
  for (const turn of [0, 90, 180, 270]) {
    const move = <T extends Piece>(p: T): T => {
      const r = rotateY(p.x - centre.x, p.z - centre.z, turn);
      return { ...p, x: round(goal.x + r.x, 4), z: round(goal.z + r.z, 4), rotation: norm(p.rotation + turn) };
    };
    const nextItems = items.map((i) => {
      const moved = move({ x: i.x, z: i.z, rotation: i.rotation_y });
      return { ...i, x: moved.x, z: moved.z, rotation_y: moved.rotation };
    });
    const nextRugs = rugs.map((r) => move(r));
    const s = score(nextItems, nextRugs);
    if (!best || s < best.score) best = { items: nextItems, rugs: nextRugs, turn, score: s };
  }
  return { items: best!.items, rugs: best!.rugs, turn: best!.turn };
}

/** How many pieces have a footprint corner outside the outline (the default fit score). */
export function outsideCount(items: PlacedItem[], polygon: Vec2[]): number {
  return items.filter((i) => (i.mount ?? "floor") === "floor" && footprintCorners(i).some((c) => !insidePolygon(c, polygon))).length;
}

/** Where to centre the arrangement: the outline's area centroid, or (an L whose centroid is outside) the inside point
 * farthest from its walls among the midpoints of its corners. */
export function interiorCentre(polygon: Vec2[]): { x: number; z: number } {
  const a = signedArea(polygon);
  let cx = 0, cz = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    const f = x1 * z2 - x2 * z1;
    cx += (x1 + x2) * f;
    cz += (z1 + z2) * f;
  }
  const c = a ? { x: cx / (6 * a), z: cz / (6 * a) } : { x: 0, z: 0 };
  if (insidePolygon(c, polygon)) return c;
  const box = bounds(polygon);
  // ponytail: midpoints of vertex pairs, the one farthest from any corner; a true pole of inaccessibility if L-rooms misplace
  let best = { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2, clearance: -1 };
  for (const p of polygon) {
    for (const q of polygon) {
      const mid = { x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2 };
      if (!insidePolygon(mid, polygon)) continue;
      const clearance = distanceToOutline([mid.x, mid.z], polygon);
      if (clearance > best.clearance) best = { ...mid, clearance };
    }
  }
  return { x: best.x, z: best.z };
}

function rugCorners(r: PlacedRug): Vec2[] {
  const hw = r.width / 2, hl = r.length / 2;
  return ([[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]] as Vec2[]).map(([x, z]) => {
    const p = rotateY(x, z, r.rotation);
    return [r.x + p.x, r.z + p.z];
  });
}

function signedArea(polygon: Vec2[]) {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    sum += x1 * z2 - x2 * z1;
  }
  return sum / 2;
}

function normal(a: Vec2, b: Vec2, sign: number): Vec2 {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  // Counter-clockwise (positive area, x right / z down): the outside is to the left of travel.
  return [(-dz / len) * -sign, (dx / len) * -sign];
}

export function distanceToOutline(p: Vec2, polygon: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz)));
  }
  return best;
}

const norm = (deg: number) => ((deg % 360) + 360) % 360;
const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;
