import { Box3, Vector3, type Mesh } from "three";
import { fmt, type ViewPart } from "./viewParts";

/** The report's measurements, one source for its pictures and its tables: sizes from the meshes' geometry and world
 * transforms (never from a picture), each part's sides put on the furniture's own axes (width x, height y, depth z),
 * alike parts grouped the way the PDF's parts table groups them, and the checks run before the PDF is made. */

export type Axis = 0 | 1 | 2; // width, height, depth
export const AXES = ["width", "height", "depth"] as const;
const PERMS: [Axis, Axis, Axis][] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/** A mesh's size on the furniture's axes (metres): its geometry's box along its own axes, scaled by its world matrix
 * (nested groups, scale and rotation included), each own axis put on the world axis it lies most along. `axes[i]`:
 * the world axis of the mesh's own axis i (what a picture's dimension line along that edge is labelled). */
export function orientedSize(mesh: Mesh): { size: Vector3; axes: [Axis, Axis, Axis] } {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  mesh.updateWorldMatrix(true, false);
  const extent = mesh.geometry.boundingBox!.getSize(new Vector3());
  const e = mesh.matrixWorld.elements;
  const columns = [0, 1, 2].map((i) => new Vector3(e[4 * i], e[4 * i + 1], e[4 * i + 2]));
  const lengths = columns.map((c, i) => c.length() * extent.getComponent(i));
  const dirs = columns.map((c) => (c.lengthSq() ? c.clone().normalize() : c));
  const best = PERMS.reduce((b, p) => {
    const score = p.reduce<number>((s, world, i) => s + Math.abs(dirs[i].getComponent(world)), 0);
    return score > b.score ? { p, score } : b;
  }, { p: PERMS[0], score: -1 }).p;
  const size = new Vector3();
  best.forEach((world, i) => size.setComponent(world, lengths[i]));
  return { size, axes: best };
}

/** One part measured on its own axes, not the world box around it. `axes[0]` is the long direction (a splayed leg's
 * real length, not the vertical height of the box it leans in). `extent` is the full size along each axis, metres.
 * `approximate` is set per axis when that size is only the straight envelope (the piece bends, or its section
 * changes along the length) and must not be cut as an exact size. */
export type ComponentFrame = {
  center: Vector3;
  axes: [Vector3, Vector3, Vector3];
  extent: [number, number, number];
  corners: Vector3[];
  approximate: [boolean, boolean, boolean];
};

/** The part's own measurement frame. A rotation stored on the node and a rotation baked into the vertices both
 * come out on the piece's edges: the tighter of the node's own axes and the axes of the vertices themselves. */
function frameFromPoints(points: Vector3[], local: [Vector3, Vector3, Vector3] | null, fallback: Box3): ComponentFrame {
  if (points.length < 4) return frameFromBox(fallback);
  const localFrame = local ? extentsAlong(points, local) : null;
  const pca = extentsAlong(points, principalAxes(points));
  const useLocal = localFrame && localFrame.volume <= pca.volume * 1.08;
  const chosen = useLocal && localFrame ? localFrame : pca;
  const order = [0, 1, 2].sort((i, j) => chosen.extent[j] - chosen.extent[i] || i - j);
  const axes = order.map((i) => chosen.axes[i]) as [Vector3, Vector3, Vector3];
  const extent = order.map((i) => chosen.extent[i]) as [number, number, number];
  const { center, corners } = boxOf(axes, chosen.bounds, order);
  return { center, axes, extent, corners, approximate: approximateAxes(points, axes, extent) };
}

export function componentFrame(mesh: Mesh): ComponentFrame {
  return frameFromPoints(worldPoints(mesh), localAxes(mesh), new Box3().setFromObject(mesh));
}

/** Every mesh of one physical component, not whichever mesh happens to be first. Meshes that share an
 * orientation keep that orientation; ones that do not are measured from the shape of all of them together. */
export function componentFrameOf(meshes: Mesh[]): ComponentFrame {
  if (!meshes.length) return frameFromBox(new Box3(new Vector3(), new Vector3()));
  if (meshes.length === 1) return componentFrame(meshes[0]);
  const box = meshes.reduce((b, m) => b.union(new Box3().setFromObject(m)), new Box3());
  const locals = meshes.map(localAxes);
  const first = locals[0];
  const aligned = Boolean(first && locals.every((axes) => axes && axes.every((axis, i) => Math.abs(axis.dot(first[i])) > 0.98)));
  return frameFromPoints(meshes.flatMap((m) => worldPoints(m)), aligned && first ? first : null, box);
}

function worldPoints(mesh: Mesh): Vector3[] {
  const pos = mesh.geometry.getAttribute("position");
  if (!pos) return [];
  mesh.updateWorldMatrix(true, false);
  const step = Math.max(1, Math.floor(pos.count / 2500));
  const out: Vector3[] = [];
  for (let i = 0; i < pos.count; i += step) out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  return out;
}

function localAxes(mesh: Mesh): [Vector3, Vector3, Vector3] | null {
  mesh.updateWorldMatrix(true, false);
  const e = mesh.matrixWorld.elements;
  const cols = [0, 1, 2].map((i) => new Vector3(e[4 * i], e[4 * i + 1], e[4 * i + 2]));
  if (cols.some((c) => c.lengthSq() < 1e-10)) return null;
  return cols.map((c) => c.normalize()) as [Vector3, Vector3, Vector3];
}

/** Eigenvectors of the point cloud, longest spread first. */
function principalAxes(points: Vector3[]): [Vector3, Vector3, Vector3] {
  const n = points.length;
  const mean = points.reduce((s, p) => s.add(p), new Vector3()).multiplyScalar(1 / n);
  const c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of points) {
    const d = [p.x - mean.x, p.y - mean.y, p.z - mean.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) c[i][j] += d[i] * d[j];
  }
  const v = jacobi(c);
  const axes = [0, 1, 2].map((i) => v[i].lengthSq() > 1e-12 ? v[i].normalize() : new Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0));
  // Right-handed, so a corner walk stays consistent.
  if (axes[0].clone().cross(axes[1]).dot(axes[2]) < 0) axes[2].negate();
  return axes as [Vector3, Vector3, Vector3];
}

/** Symmetric 3×3 Jacobi. Returns the three eigenvectors. */
function jacobi(m: number[][]): [Vector3, Vector3, Vector3] {
  const a = m.map((row) => row.slice());
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let n = 0; n < 32; n++) {
    let p = 0, q = 1, max = 0;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (Math.abs(a[i][j]) > max) { max = Math.abs(a[i][j]); p = i; q = j; }
    if (max < 1e-12) break;
    const apq = a[p][q];
    const tau = (a[q][q] - a[p][p]) / (2 * apq);
    const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    a[p][p] -= t * apq;
    a[q][q] += t * apq;
    a[p][q] = a[q][p] = 0;
    for (let k = 0; k < 3; k++) {
      if (k === p || k === q) continue;
      const aik = a[k][p], aiq = a[k][q];
      a[k][p] = a[p][k] = c * aik - s * aiq;
      a[k][q] = a[q][k] = s * aik + c * aiq;
    }
    for (let k = 0; k < 3; k++) {
      const vip = v[k][p], viq = v[k][q];
      v[k][p] = c * vip - s * viq;
      v[k][q] = s * vip + c * viq;
    }
  }
  return [0, 1, 2].map((col) => new Vector3(v[0][col], v[1][col], v[2][col])) as [Vector3, Vector3, Vector3];
}

function extentsAlong(points: Vector3[], axes: [Vector3, Vector3, Vector3]) {
  const bounds = axes.map((axis) => {
    let lo = Infinity, hi = -Infinity;
    for (const p of points) {
      const t = p.dot(axis);
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
    return { lo, hi };
  });
  const extent = bounds.map((b) => Math.max(0, b.hi - b.lo)) as [number, number, number];
  return { axes, bounds, extent, volume: extent[0] * extent[1] * extent[2] };
}

function boxOf(axes: [Vector3, Vector3, Vector3], bounds: { lo: number; hi: number }[], order: number[]) {
  const ordered = order.map((i) => bounds[i]);
  const center = new Vector3();
  axes.forEach((axis, i) => center.addScaledVector(axis, (ordered[i].lo + ordered[i].hi) / 2));
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) => {
    const p = center.clone();
    axes.forEach((axis, i) => p.addScaledVector(axis, (bits & (1 << i) ? ordered[i].hi : ordered[i].lo) - (ordered[i].lo + ordered[i].hi) / 2));
    return p;
  });
  return { center, corners };
}

function frameFromBox(box: Box3): ComponentFrame {
  const size = box.getSize(new Vector3());
  const axes: [Vector3, Vector3, Vector3] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  const extent: [number, number, number] = [size.x, size.y, size.z];
  const center = box.getCenter(new Vector3());
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  return { center, axes, extent, corners, approximate: [false, false, false] };
}

/** A straight prism has one section. A bend makes the long axis only a chord; a changing section makes the
 * cross-section the outer envelope, not the size to cut. */
function approximateAxes(points: Vector3[], axes: [Vector3, Vector3, Vector3], extent: [number, number, number]): [boolean, boolean, boolean] {
  if (extent[0] < 1e-4) return [false, false, false];
  let lo = Infinity;
  const along = points.map((p) => p.dot(axes[0]));
  for (const t of along) if (t < lo) lo = t;
  const bands: number[][] = [[], [], []];
  const off: Vector3[][] = [[], [], []];
  for (let i = 0; i < points.length; i++) {
    const u = (along[i] - lo) / extent[0];
    const band = u < 0.2 ? 0 : u > 0.8 ? 2 : 1;
    const radial = points[i].clone().addScaledVector(axes[0], -along[i]);
    bands[band].push(Math.hypot(radial.dot(axes[1]), radial.dot(axes[2])));
    off[band].push(radial);
  }
  const radius = (xs: number[]) => (xs.length ? Math.max(...xs) : 0);
  const [r0, r1, r2] = bands.map(radius);
  const taper = r1 > 1e-4 && (r0 > 1e-4 || r2 > 1e-4) && Math.max(r0, r1, r2) / Math.max(1e-6, Math.min(...[r0, r1, r2].filter((r) => r > 1e-4))) > 1.35;
  const mean = (vs: Vector3[]) => vs.reduce((s, v) => s.add(v), new Vector3()).multiplyScalar(1 / Math.max(1, vs.length));
  const bow = off[1].length && (off[0].length || off[2].length) ? mean(off[1]).distanceTo(mean([...off[0], ...off[2]])) : 0;
  const bend = bow > Math.max(extent[1], extent[2], 0.01) * 0.75;
  // A rectangular bar has all four corners of its section along its middle. A foot, a taper or a round
  // section does not: those two sizes are the box around the section, not a rectangle to cut.
  const square = sectionFills(points, axes, along, lo, extent[0]);
  const section = taper || bend || !square;
  return [bend, section, section];
}

/** All four corners of the section run along the piece. A box does; a foot wider than its shaft, or a round
 * section, does not, so that section is only the box around it. */
function sectionFills(points: Vector3[], axes: [Vector3, Vector3, Vector3], along: number[], lo: number, length: number): boolean {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const coords: [number, number, number][] = [];
  for (let i = 0; i < points.length; i++) {
    const x = points[i].dot(axes[1]);
    const y = points[i].dot(axes[2]);
    coords.push([x, y, (along[i] - lo) / length]);
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const mx = (x1 - x0) * 0.2, my = (y1 - y0) * 0.2;
  if (mx < 1e-4 || my < 1e-4) return false;
  const span = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
  for (const [x, y, u] of coords) {
    const cx = x <= x0 + mx ? 0 : x >= x1 - mx ? 1 : -1;
    const cy = y <= y0 + my ? 0 : y >= y1 - my ? 1 : -1;
    if (cx < 0 || cy < 0) continue;
    const bin = span[cx + cy * 2];
    if (u < bin[0]) bin[0] = u;
    if (u > bin[1]) bin[1] = u;
  }
  return span.every(([a, b]) => b - a > 0.4);
}

/** The sizes of a part's pieces on the furniture's axes and how many: alike pieces (within 1 %) one size × n; else
 * the box around them all (`axes` the world's own). */
export function partSize(meshes: Mesh[]): { size: Vector3; quantity: number; axes: [Axis, Axis, Axis] } {
  const sized = meshes.map(orientedSize);
  const first = sized[0];
  if (sized.every((s) => s.size.distanceTo(first.size) <= 0.01 * first.size.length() + 1e-4)) return { size: first.size, quantity: sized.length, axes: first.axes };
  return { size: meshes.reduce((box, m) => box.union(new Box3().setFromObject(m)), new Box3()).getSize(new Vector3()), quantity: 1, axes: [0, 1, 2] };
}

/** A part's name as the parts table shows it. */
export const tableName = (p: ViewPart, lang: "ar" | "en") => (lang === "ar" ? p.main_name_ar || p.name_ar || p.name : p.main_name || p.name);

/** One row of the parts table: identical parts (same name, material, group and sizes, to the millimetre) and their
 * count; parts that differ at all get rows of their own (no ranges: a carpenter cuts one size per row). The same rule
 * as the PDF's (backend request_report._components), so a close-up and its row agree. */
export type Row = { parts: ViewPart[]; quantity: number; lo: Record<(typeof AXES)[number], number>; hi: Record<(typeof AXES)[number], number> };
export const SAME_WITHIN = 0.05; // cm: the same size once rounded to the millimetre
const GROUP_ORDER = ["structure", "doors", "drawers", "shelves", "accessories"];

export function tableRows(parts: ViewPart[], lang: "ar" | "en"): Row[] {
  const key = (p: ViewPart) => JSON.stringify([tableName(p, lang), p.kind, p.material, p.board, p.board_mm, p.surface, p.paint, p.texture, p.added, p.group]);
  const rows: (Row & { key: string })[] = [];
  for (const p of parts) {
    const k = key(p);
    const same = rows.find((r) => r.key === k && AXES.every((a) => Math.abs(p[a] - r.lo[a]) <= SAME_WITHIN && Math.abs(p[a] - r.hi[a]) <= SAME_WITHIN));
    if (same) {
      same.parts.push(p);
      same.quantity += p.quantity;
      for (const a of AXES) [same.lo[a], same.hi[a]] = [Math.min(same.lo[a], p[a]), Math.max(same.hi[a], p[a])];
    } else rows.push({ key: k, parts: [p], quantity: p.quantity, lo: { width: p.width, height: p.height, depth: p.depth }, hi: { width: p.width, height: p.height, depth: p.depth } });
  }
  const rank = (r: Row) => GROUP_ORDER.indexOf(r.parts[0].group);
  return rows.sort((a, b) => rank(a) - rank(b)).map(({ parts: ps, quantity, lo, hi }) => ({ parts: ps, quantity, lo, hi }));
}

/** A size as the table prints it: one number, or the range of alike parts ("36–37.5"). */
export const span = (lo: number, hi: number) => (Math.abs(hi - lo) < 0.05 ? fmt(lo) : `${fmt(lo)}–${fmt(hi)}`);

const WORDS = {
  ar: { width: "العرض", height: "الارتفاع", depth: "العمق", thickness: "السُمك", length: "الطول", cm: "سم" },
  en: { width: "Width", height: "Height", depth: "Depth", thickness: "Thickness", length: "Length", cm: "cm" },
};

/** The labels of a row's picture, by the mesh's own axis (`axes`: own axis → world axis).
 * A flat panel uses the cutting list's words: the longest edge is Length, the other face Width, the thinnest Thickness.
 * A solid part keeps the world axis (width, height, depth). The numbers are the table's, never a new measurement. */
export function axisTexts(row: Row, axes: [Axis, Axis, Axis], lang: "ar" | "en"): string[] {
  const w = WORDS[lang];
  const flat = row.parts.some((p) => p.thickness > 0);
  const name = axes.map((world) => w[AXES[world]]);
  if (flat) {
    const rank = axes.map((world, i) => ({ i, size: row.hi[AXES[world]] })).sort((a, b) => b.size - a.size || a.i - b.i);
    const face = [w.length, w.width, w.thickness];
    rank.forEach((r, n) => { name[r.i] = face[n]; });
  }
  return axes.map((world, i) => `${name[i]} ${span(row.lo[AXES[world]], row.hi[AXES[world]])} ${w.cm}`);
}

/** One finding, rendered by the PDF in its own language (backend request_report c_*): `parts` are part ids.
 * critical: the report is not ready for manufacturing until it is confirmed or fixed; warning: to check; info: to note. */
export type Check = { level: "critical" | "warning" | "info"; code: "approx" | "mismatch" | "units" | "missing" | "exceeds" | "over_request" | "axis" | "overlap" | "joint" | "clearance" | "drawer" | "shelf"; parts: string[]; params: Record<string, number | string> };
type Cm = { width: number; height: number; depth: number };
/** A part's box in the model at rest (cm, world axes). */
export type RestBox = { min: [number, number, number]; max: [number, number, number] };

const OVERLAP = 0.5; // cm: pieces that go further into each other than this do not fit as modelled
const CLEARANCE = 0.1; // cm: doors closer than this have no gap to open
const DRAWER_GAP = 1.0; // cm: less room than this beside a panel is tight for a slide; a normal 1.2 cm gap is not flagged
const SHELF_GAP = 0.3; // cm: a shelf this close to a side, but not housed in it, does not meet the panel
const round = (v: number) => Math.round(v * 10) / 10;

/** The checks before the PDF: never changes a size, only says what does not add up. Sizes that are estimates (the
 * real size unknown) or differ from what the customer asked for are critical: they must be confirmed first. `requested`: the customer's size
 * (cm; null when none was set); `model`: the 3D model's, measured; `boxes`: the main parts at rest. */
export function checkMeasurements({ parts, model, requested, scaleKnown, boxes }: { parts: ViewPart[]; model: Cm; requested: Cm | null; scaleKnown: boolean; boxes: Map<string, RestBox> }): Check[] {
  const checks: Check[] = [];
  if (!scaleKnown) checks.push({ level: "critical", code: "approx", parts: [], params: {} });
  if (requested) {
    for (const a of AXES) {
      const diff = model[a] - requested[a];
      if (Math.abs(diff) > Math.max(1, 0.01 * requested[a])) checks.push({ level: "critical", code: "mismatch", parts: [], params: { axis: a, requested: round(requested[a]), model: round(model[a]), diff: round(diff) } });
    }
  }
  if (AXES.some((a) => !(model[a] >= 10 && model[a] <= 600))) checks.push({ level: "critical", code: "units", parts: [], params: { width: round(model.width), height: round(model.height), depth: round(model.depth) } });
  const main = parts.filter((p) => p.main);
  for (const p of main) {
    if (AXES.some((a) => !(p[a] > 0) || !Number.isFinite(p[a]))) {
      checks.push({ level: "critical", code: "missing", parts: [p.id], params: {} });
      continue;
    }
    for (const a of AXES) if (p[a] > model[a] + 0.5) checks.push({ level: "critical", code: "exceeds", parts: [p.id], params: { axis: a, value: round(p[a]), overall: round(model[a]) } });
    // Larger than the size the customer asked for, even when the 3D model is larger still. The part is not resized.
    if (requested) for (const a of AXES) if (p[a] > requested[a] + 0.5) checks.push({ level: "critical", code: "over_request", parts: [p.id], params: { axis: a, value: round(p[a]), overall: round(requested[a]) } });
    // A door or a drawer front is thinnest front to back; a shelf top to bottom.
    const expected = p.group === "doors" ? "depth" : p.group === "shelves" ? "height" : null;
    if (expected && p.thickness && AXES.reduce((m, a) => (p[a] < p[m] ? a : m), "width" as (typeof AXES)[number]) !== expected) checks.push({ level: "warning", code: "axis", parts: [p.id], params: { expected } });
  }
  // How far two boxes go into each other on each axis (negative: the gap between them).
  const into = (a: RestBox, b: RestBox) => [0, 1, 2].map((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]));
  const solid = main.filter((p) => p.group !== "accessories" && boxes.has(p.id));
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const [p, q] = [solid[i], solid[j]];
      const d = into(boxes.get(p.id)!, boxes.get(q.id)!);
      if (d.every((v) => v > OVERLAP)) {
        // No deeper than half the thicker board: a groove or housing (a shelf let into a side, a back panel in its
        // groove), to confirm. Deeper: the two pieces fill the same space, a modelling error.
        const depth = round(Math.min(...d));
        const board = Math.max(p.thickness, q.thickness);
        const joint = board > 0 && depth <= board / 2 + 0.05;
        checks.push({ level: joint ? "info" : "warning", code: joint ? "joint" : "overlap", parts: [p.id, q.id], params: { depth } });
      }
      else if (p.group === "doors" && q.group === "doors" && d[1] > 0 && d[2] > -CLEARANCE && d[0] > -CLEARANCE) {
        checks.push({ level: "warning", code: "clearance", parts: [p.id, q.id], params: { gap: round(Math.max(0, -d[0])) } }); // side by side, touching
      }
      else if ((p.group === "drawers") !== (q.group === "drawers")) {
        // A gap, not an intersection. Too little room beside a panel, or almost none above or below the box.
        const other = p.group === "drawers" ? q : p;
        if (other.group === "structure" || other.group === "shelves") {
          const side = d[1] > 0 && d[2] > 0 && d[0] < 0 && d[0] > -DRAWER_GAP;
          const vertical = d[0] > 0 && d[2] > 0 && d[1] < 0 && d[1] > -SHELF_GAP;
          if (side || vertical) checks.push({ level: "warning", code: "drawer", parts: [p.id, q.id], params: { gap: round(-(side ? d[0] : d[1])) } });
        }
      }
      else if ((p.group === "shelves") !== (q.group === "shelves")) {
        const other = p.group === "shelves" ? q : p;
        if (other.group === "structure" && d[1] > 0 && d[2] > 0 && d[0] < 0 && d[0] > -SHELF_GAP) {
          checks.push({ level: "warning", code: "shelf", parts: [p.id, q.id], params: { gap: round(-d[0]) } });
        }
      }
    }
  }
  return checks;
}
