import type { PlanGeometry, PlacedItem } from "./types";

type Pt = { x: number; z: number };

/** Same convention as three.js `rotation.y`: +θ turns +X towards −Z (counter-clockwise seen from above). */
export function rotateY(x: number, z: number, deg: number): Pt {
  const r = (deg * Math.PI) / 180;
  return { x: x * Math.cos(r) + z * Math.sin(r), z: -x * Math.sin(r) + z * Math.cos(r) };
}

type Sized = Pick<PlacedItem, "width_m" | "height_m" | "depth_m" | "size">;

/**
 * A w × h × d box standing on y = 0, tilted by `deg` about its own X axis through its base centre.
 * Returns its floor footprint depth and height after the tilt, the footprint centre's shift along the
 * item's local z, and how far it must be lifted so its lowest corner touches the floor.
 * (three.js rotation.x: y' = y·cos − z·sin, z' = y·sin + z·cos.)
 */
/** A box standing on its base centre, tilted `deg` about its own X axis and `degZ` about its own Z axis (three.js
 * Euler XYZ, as drawn): the size it then takes up, where its footprint centre moved (`shift` along z, `shiftX` along
 * x) and how far it must be lifted so no corner goes below the floor. Measured from its eight corners. */
export function tilted(size: { width: number; height: number; depth: number }, deg = 0, degZ = 0) {
  const [a, b] = [(deg * Math.PI) / 180, (degZ * Math.PI) / 180];
  const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  for (const x of [-size.width / 2, size.width / 2]) for (const y of [0, size.height]) for (const z of [-size.depth / 2, size.depth / 2]) {
    // Rz first, then Rx (Euler XYZ applied to a vector).
    const x1 = x * cb - y * sb, y1 = x * sb + y * cb;
    xs.push(x1);
    ys.push(y1 * ca - z * sa);
    zs.push(y1 * sa + z * ca);
  }
  const span = (v: number[]) => Math.max(...v) - Math.min(...v);
  return {
    width: span(xs), height: span(ys), depth: span(zs),
    shift: (Math.max(...zs) + Math.min(...zs)) / 2,
    shiftX: (Math.max(...xs) + Math.min(...xs)) / 2,
    lift: -Math.min(...ys) + 0, // + 0: never -0
  };
}

export const normalizeYaw = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
export const clampTilt = (deg: number) => Math.max(-90, Math.min(90, Math.round(deg)));

/** What collides is what is drawn: the rendered size when known, else the catalogue size. */
export function physicalSize(item: Sized) {
  return item.size ?? { width: item.width_m, height: item.height_m, depth: item.depth_m };
}

type Footprinted = Pick<PlacedItem, "x" | "z" | "width_m" | "height_m" | "depth_m" | "rotation_y" | "rotation_x" | "rotation_z" | "size" | "shape" | "arm_m">;

const isL = (item: Pick<PlacedItem, "shape">) => item.shape === "l_left" || item.shape === "l_right";

/**
 * L-shaped unit in its own frame (bounding box centred on the origin, front facing +z): the back arm
 * runs along −z across the whole width; the side arm runs along −x (l_left) or +x (l_right). Returns the
 * two arm rectangles, the 6-point outline and the corner point (where the two walls meet).
 */
export function lLocal(width: number, depth: number, arm: number, shape: "l_left" | "l_right") {
  const hw = width / 2;
  const hd = depth / 2;
  const a = Math.min(arm, width, depth);
  const left = shape === "l_left";
  const sx = left ? -hw : hw; // side-arm wall
  const ix = left ? -hw + a : hw - a; // side-arm inner face
  const back: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, -hd + a], [-hw, -hd + a]];
  const side: [number, number][] = left ? [[sx, -hd + a], [ix, -hd + a], [ix, hd], [sx, hd]] : [[ix, -hd + a], [sx, -hd + a], [sx, hd], [ix, hd]];
  const outline: [number, number][] = left
    ? [[-hw, -hd], [hw, -hd], [hw, -hd + a], [ix, -hd + a], [ix, hd], [-hw, hd]]
    : [[-hw, -hd], [hw, -hd], [hw, hd], [ix, hd], [ix, -hd + a], [-hw, -hd + a]];
  return { rects: [back, side], outline, corner: [sx, -hd] as [number, number] };
}

/** Rendered arm depth: the catalogue arm scaled like the rest of the model. */
function armOf(item: Footprinted) {
  const size = physicalSize(item);
  const scale = item.width_m ? size.width / item.width_m : 1;
  return (item.arm_m ?? Math.min(size.width, size.depth) * 0.35) * scale;
}

const place = (item: Footprinted) => ([x, z]: [number, number]) => {
  const p = rotateY(x, z, item.rotation_y);
  return { x: p.x + item.x, z: p.z + item.z };
};

/** The footprint as rectangles (one, or the two arms of an L) in world space, for overlap tests. */
export function footprintRects(item: Footprinted): Pt[][] {
  if (!isL(item)) return [footprintCorners(item)];
  const size = physicalSize(item);
  return lLocal(size.width, size.depth, armOf(item), item.shape as "l_left" | "l_right").rects.map((r) => r.map(place(item)));
}

/** Rotated footprint of the furniture at its physical size (an L's 6-point outline for corner units). */
export function footprintCorners(item: Footprinted): Pt[] {
  if (isL(item)) {
    const size = physicalSize(item);
    return lLocal(size.width, size.depth, armOf(item), item.shape as "l_left" | "l_right").outline.map(place(item));
  }
  const t = tilted(physicalSize(item), item.rotation_x, item.rotation_z);
  const hw = t.width / 2;
  const hd = t.depth / 2;
  return [
    [t.shiftX - hw, t.shift - hd],
    [t.shiftX + hw, t.shift - hd],
    [t.shiftX + hw, t.shift + hd],
    [t.shiftX - hw, t.shift + hd],
  ].map(([x, z]) => {
    const p = rotateY(x, z, item.rotation_y);
    return { x: p.x + item.x, z: p.z + item.z };
  });
}

export function insidePolygon(pt: Pt, polygon: [number, number][]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0], zi = polygon[i][1];
    const xj = polygon[j][0], zj = polygon[j][1];
    const intersect = zi > pt.z !== zj > pt.z && pt.x < ((xj - xi) * (pt.z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Clear length of the room through `center` along direction `dir` (unit vector): the span between
 * the nearest wall faces on either side. This is what a sofa aligned with that axis must fit in.
 */
export function clearSpan(center: Pt, dir: Pt, polygon: [number, number][]): number {
  let ahead = Infinity;
  let behind = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = { x: polygon[j][0], z: polygon[j][1] };
    const b = { x: polygon[i][0], z: polygon[i][1] };
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const denom = dir.x * ez - dir.z * ex;
    if (Math.abs(denom) < 1e-12) continue;
    const t = ((a.x - center.x) * ez - (a.z - center.z) * ex) / denom; // along dir
    const s = ((a.x - center.x) * dir.z - (a.z - center.z) * dir.x) / denom; // along edge
    if (s < 0 || s > 1) continue;
    if (t >= 0) ahead = Math.min(ahead, t);
    else behind = Math.min(behind, -t);
  }
  return ahead + behind;
}

export function localWarnings(item: PlacedItem, geometry: PlanGeometry | null, others: PlacedItem[]): string[] {
  if (!geometry?.rooms.length) return ["Place furniture after a room exists."];
  if (item.category === "door") return []; // stands in a doorway (outside the room outlines); its fit is checked when it is placed
  const warnings: string[] = [];
  // A tilted item's footprint centre moves along its own z: measure the room from there.
  const size = tilted(physicalSize(item), item.rotation_x, item.rotation_z);
  const offset = rotateY(size.shiftX, size.shift, item.rotation_y);
  const center = { x: item.x + offset.x, z: item.z + offset.z };
  const room = geometry.rooms.find((entry) => insidePolygon(center, entry.polygon));
  if (!room) return [`${item.title} is outside the rooms.`];

  // Typed-in rooms (source "dimensions") are outlined along the walls' centre lines, and each wall is drawn half its
  // thickness either side of that line: the furniture keeps that far from the outline, or it sinks into the plaster.
  // Plans read from an image are outlined along the wall faces already (as in cornerSnap).
  const inset = geometry.source === "dimensions" ? (geometry.wall_thickness ?? 0) / 2 : 0;
  // Never resize to fit: report how much is missing along each of the furniture's own axes.
  const along = rotateY(1, 0, item.rotation_y);
  const across = rotateY(0, 1, item.rotation_y);
  const spanW = clearSpan(center, along, room.polygon) - 2 * inset;
  const spanD = clearSpan(center, across, room.polygon) - 2 * inset;
  if (size.width > spanW + 0.005) warnings.push(`${item.title} is ${size.width.toFixed(2)} m wide but ${room.name} has ${spanW.toFixed(2)} m there (${(size.width - spanW).toFixed(2)} m short).`);
  if (size.depth > spanD + 0.005) warnings.push(`${item.title} is ${size.depth.toFixed(2)} m deep but ${room.name} has ${spanD.toFixed(2)} m there (${(size.depth - spanD).toFixed(2)} m short).`);
  const own = physicalSize(item);
  const padded = inset ? { ...item, size: { width: own.width + 2 * inset, height: own.height, depth: own.depth + 2 * inset } } : item;
  if (!warnings.length && footprintCorners(padded).some((c) => !insidePolygon(c, room.polygon))) {
    warnings.push(`${item.title} intersects a wall. Move it into the room.`);
  }
  if ((item.mount ?? "floor") === "floor" && blocksDoor(item, geometry)) warnings.push(`${item.title} blocks a door.`);
  if (size.height > geometry.height + 0.01) {
    warnings.push(`${item.title} exceeds room height by ${(size.height - geometry.height).toFixed(2)} m.`);
  }
  for (const other of others) {
    if (other.instanceId === item.instanceId) continue;
    // A ceiling light hangs above the furniture: only same-level items can collide.
    if ((other.mount ?? "floor") !== (item.mount ?? "floor")) continue;
    // A TV may stand on a table: the two never collide (restOnSurfaces lifts the TV onto it).
    if (onTable(item, other) || onTable(other, item)) continue;
    if (footprintsOverlap(item, other)) warnings.push(`${item.title} intersects ${other.title}.`);
  }
  return warnings;
}

/** Clear floor kept in front of and behind each doorway (its swing and the way through), in metres. */
export const DOOR_CLEARANCE = 0.9;

/** The piece's footprint reaches into a doorway's clear zone (either side of the opening). */
export function blocksDoor(item: PlacedItem, geometry: PlanGeometry): boolean {
  for (const door of (geometry.doors ?? []) as { start?: [number, number]; end?: [number, number] }[]) {
    if (!door?.start || !door?.end) continue;
    const [ax, az] = door.start, [bx, bz] = door.end;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.2) continue;
    const nx = (-(bz - az) / len) * DOOR_CLEARANCE, nz = ((bx - ax) / len) * DOOR_CLEARANCE;
    const zone: Pt[] = [{ x: ax - nx, z: az - nz }, { x: bx - nx, z: bz - nz }, { x: bx + nx, z: bz + nz }, { x: ax + nx, z: az + nz }];
    if (footprintRects(item).some((rect) => rectsOverlap(rect, zone))) return true;
  }
  return false;
}

/** Separating-axis test on the rotated rectangles; an L counts as its two arms (its empty corner is free). */
export function footprintsOverlap(a: PlacedItem, b: PlacedItem) {
  return footprintRects(a).some((ra) => footprintRects(b).some((rb) => rectsOverlap(ra, rb)));
}

function rectsOverlap(pa: Pt[], pb: Pt[]) {
  for (const poly of [pa, pb]) {
    for (let i = 0; i < 2; i++) {
      const p = poly[i];
      const q = poly[i + 1];
      const axis = { x: -(q.z - p.z), z: q.x - p.x };
      const project = (pts: Pt[]) => pts.map((v) => v.x * axis.x + v.z * axis.z);
      const ra = project(pa);
      const rb = project(pb);
      if (Math.max(...ra) <= Math.min(...rb) + 1e-9 || Math.max(...rb) <= Math.min(...ra) + 1e-9) return false;
    }
  }
  return true;
}

export function nearestWallDistance(item: PlacedItem, geometry: PlanGeometry | null): number | null {
  if (!geometry?.walls.length) return null;
  const pt = { x: item.x, z: item.z };
  let best = Infinity;
  for (const wall of geometry.walls) {
    const d = distToSegment(pt, { x: wall.start[0], z: wall.start[1] }, { x: wall.end[0], z: wall.end[1] });
    best = Math.min(best, d);
  }
  return best;
}

function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

/**
 * Carpet fit: the catalogue width × length (never resized) at its rotation must lie inside one room and
 * fit that room's clear span along both of its axes. Carpets may overlap furniture, so others are ignored.
 */
export function rugWarnings(
  rug: { name: string; width: number; length: number; x: number; z: number; rotation: number; tilt?: number },
  geometry: PlanGeometry | null,
): string[] {
  const asItem = {
    instanceId: "__rug__",
    modelId: "",
    title: rug.name,
    company: "",
    glbUrl: "",
    width_m: rug.width,
    height_m: 0,
    depth_m: rug.length,
    x: rug.x,
    y: 0,
    z: rug.z,
    rotation_y: rug.rotation,
    rotation_x: rug.tilt ?? 0,
    warnings: [],
  } satisfies PlacedItem;
  // localWarnings calls the carpet's length its "depth": say length in carpet messages.
  return localWarnings(asItem, geometry, []).map((w) => w.replace(" m deep but ", " m long but "));
}

/**
 * Auto-fix a placement: the nearest position (same rotation) where the item has no warnings,
 * searching outward in 5 cm rings up to 3 m. null when nothing nearby fits (e.g. wider than the room).
 * ponytail: ring search, ~1000 cheap checks worst case; a proper free-space solver if plans get dense.
 */
export function nearestValidSpot(item: PlacedItem, geometry: PlanGeometry, others: PlacedItem[]): { x: number; z: number } | null {
  const fits = (x: number, z: number) => localWarnings({ ...item, x, z }, geometry, others).length === 0;
  if (fits(item.x, item.z)) return { x: item.x, z: item.z };
  for (let r = 0.05; r <= 3 + 1e-9; r += 0.05) {
    const steps = Math.max(8, Math.round((2 * Math.PI * r) / 0.1));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * 2 * Math.PI;
      const x = item.x + r * Math.cos(a);
      const z = item.z + r * Math.sin(a);
      if (fits(x, z)) return { x, z };
    }
  }
  return null;
}

/** Inside the walls: in a room, its whole footprint within it, under the ceiling. Other furniture is ignored. */
export function insideWalls(item: PlacedItem, geometry: PlanGeometry | null): boolean {
  return localWarnings(item, geometry, []).length === 0;
}

/**
 * Where an item heading for `to` may go without leaving the walls: `to` itself when it is inside,
 * else the closest point to it the item can slide to from where it is now (straight, or along a wall
 * one axis at a time). An item that is already outside goes to the nearest spot inside.
 */
export function slideInsideWalls(item: PlacedItem, to: { x: number; z: number }, geometry: PlanGeometry | null): { x: number; z: number } {
  if (!geometry?.rooms.length) return to;
  const ok = (p: { x: number; z: number }) => insideWalls({ ...item, x: p.x, z: p.z }, geometry);
  if (ok(to)) return to;
  const from = { x: item.x, z: item.z };
  if (!ok(from)) return nearestValidSpot({ ...item, x: to.x, z: to.z }, geometry, []) ?? from;
  // Furthest valid point on a -> b (a is valid): bisection, 1 mm on a 10 m move.
  const reach = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    if (ok(b)) return b;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (ok({ x: a.x + (b.x - a.x) * mid, z: a.z + (b.z - a.z) * mid })) lo = mid;
      else hi = mid;
    }
    return { x: a.x + (b.x - a.x) * lo, z: a.z + (b.z - a.z) * lo };
  };
  const xFirst = reach(from, { x: to.x, z: from.z });
  const zFirst = reach(from, { x: from.x, z: to.z });
  const candidates = [reach(from, to), reach(xFirst, { x: xFirst.x, z: to.z }), reach(zFirst, { x: to.x, z: zFirst.z })];
  return candidates.reduce((best, c) => (Math.hypot(c.x - to.x, c.z - to.z) < Math.hypot(best.x - to.x, best.z - to.z) ? c : best));
}

// Pieces of the room's own 3D files carry no catalogue category: what they are is read from their names too.
const SURFACE = /table|desk|console|sideboard|buffet|cabinet|dresser|chest|nightstand|bedside|shelf|shelves|stand|stool|counter|طاولة|ترابيزة|تربيزة|كومود|منضدة|بوفيه|رف|مكتب|كونسول/i;
const TABLETOP = /lamp|light|vase|tray|book|bowl|basket|candle|clock|plant|pot|sculpture|decor|frame|مصباح|أباجورة|اباجورة|لمبة|إضاءة|فازة|مزهرية|صينية|كتاب|كتب|طبق|سلة|شمعة|ساعة|نبات|تحفة|ديكور/i;
const isTable = (i: Pick<PlacedItem, "category" | "title">) =>
  i.category === "table" || (i.category !== "lighting" && SURFACE.test(i.title ?? "") && !TABLETOP.test(i.title ?? "")); // a table lamp is not a table
/** What stands on a table top when placed over one: TVs, and lamps and table decor small enough for a table (table
 * and bedside lamps, night lights, letter lamps, vases, trays, books); a floor lamp stays on the floor. */
export const TABLE_LAMP_MAX = 0.9;
export const liftsOntoTables = (category: string | undefined, title: string | undefined, height: number) =>
  category === "tv" || ((category === "lighting" || TABLETOP.test(title ?? "")) && height <= TABLE_LAMP_MAX);
export const standsOnTables = (i: PlacedItem) => liftsOntoTables(i.category, i.title, physicalSize(i).height);
const onTable = (top: PlacedItem, below: PlacedItem) => standsOnTables(top) && isTable(below);

/** Height of the highest table top under the item's centre, or 0 when it stands on the floor. */
export function surfaceHeight(item: Pick<PlacedItem, "x" | "z" | "instanceId">, others: PlacedItem[]): number {
  let top = 0;
  for (const t of others) {
    if (t.instanceId === item.instanceId || !isTable(t)) continue;
    const corners = footprintCorners(t).map((c) => [c.x, c.z] as [number, number]);
    if (!insidePolygon({ x: item.x, z: item.z }, corners)) continue;
    top = Math.max(top, (t.y ?? 0) + tilted(physicalSize(t), t.rotation_x, t.rotation_z).height);
  }
  return top;
}

/** TVs and table lamps stand on whatever table is under them (or the floor); everything else keeps its height. */
export function restOnSurfaces(list: PlacedItem[]): PlacedItem[] {
  return list.map((item) => {
    if (!standsOnTables(item) || item.mount === "ceiling") return item;
    const y = surfaceHeight(item, list);
    return Math.abs((item.y ?? 0) - y) < 1e-9 ? item : { ...item, y };
  });
}

/**
 * Fit a window on a wall face at the clicked point: keep it whole inside the wall (shifted in from
 * the ends / floor / top), or say why it cannot fit. Returns the centre position along the wall and height.
 */
export function fitWindowOnWall(
  win: { name: string; width: number; height: number },
  wall: { length: number; height: number; start: [number, number]; end: [number, number] },
  along: number,
  y: number,
): { along: number; y: number } | { problem: string } {
  const length = wall.length || Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
  if (win.width > length + 1e-6) return { problem: `${win.name} is ${win.width.toFixed(2)} m wide but this wall is ${length.toFixed(2)} m.` };
  if (win.height > wall.height + 1e-6) return { problem: `${win.name} is ${win.height.toFixed(2)} m high but this wall is ${wall.height.toFixed(2)} m.` };
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return { along: clamp(along, win.width / 2, length - win.width / 2), y: clamp(y, win.height / 2, wall.height - win.height / 2) };
}

/**
 * Snap an L-shaped unit into the room corner nearest the cursor (within `reach` m): its corner on the
 * room corner and each arm along one of the two walls. Only right-angle inside corners qualify. Room
 * outlines of typed-in rooms run along wall centre lines, so the unit is inset by half a wall there.
 */
export function cornerSnap(
  unit: { shape: "l_left" | "l_right"; width: number; depth: number; arm: number },
  geometry: Pick<PlanGeometry, "rooms" | "zones" | "source" | "wall_thickness">,
  cursor: { x: number; z: number },
  reach = 1.5,
): { x: number; z: number; rotation: number } | null {
  const areas = geometry.zones?.length ? geometry.zones : geometry.rooms;
  const inset = (geometry.source === "dimensions" ? (geometry.wall_thickness ?? 0) / 2 : 0) + 0.005;
  const { corner } = lLocal(unit.width, unit.depth, unit.arm, unit.shape);
  // Directions from the unit's corner along its two arms (local frame).
  const along: [Pt, Pt] = [{ x: unit.shape === "l_left" ? 1 : -1, z: 0 }, { x: 0, z: 1 }];
  let best: { x: number; z: number; rotation: number; d: number } | null = null;
  for (const area of areas) {
    const poly = area.polygon;
    for (let i = 0; i < poly.length; i++) {
      const v = { x: poly[i][0], z: poly[i][1] };
      const d = Math.hypot(cursor.x - v.x, cursor.z - v.z);
      if (d > reach || (best && d >= best.d)) continue;
      const unitDir = (p: [number, number]) => {
        const dx = p[0] - v.x;
        const dz = p[1] - v.z;
        const l = Math.hypot(dx, dz) || 1;
        return { x: dx / l, z: dz / l };
      };
      const e1 = unitDir(poly[(i + 1) % poly.length]);
      const e2 = unitDir(poly[(i - 1 + poly.length) % poly.length]);
      if (Math.abs(e1.x * e2.x + e1.z * e2.z) > 0.2) continue; // not a right angle
      if (!insidePolygon({ x: v.x + 0.1 * (e1.x + e2.x), z: v.z + 0.1 * (e1.z + e2.z) }, poly)) continue; // outside corner
      for (const rotation of [0, 90, 180, 270]) {
        const a = rotateY(along[0].x, along[0].z, rotation);
        const b = rotateY(along[1].x, along[1].z, rotation);
        const fits = (p: Pt, q: Pt) => a.x * p.x + a.z * p.z > 0.9 && b.x * q.x + b.z * q.z > 0.9;
        if (!fits(e1, e2) && !fits(e2, e1)) continue;
        const cw = { x: v.x + inset * (e1.x + e2.x), z: v.z + inset * (e1.z + e2.z) };
        const c = rotateY(corner[0], corner[1], rotation);
        best = { x: cw.x - c.x, z: cw.z - c.z, rotation, d };
        break;
      }
    }
  }
  return best && { x: best.x, z: best.z, rotation: best.rotation };
}

