import { BufferAttribute, BufferGeometry, Vector3, type InterleavedBufferAttribute } from "three";

/** How a part's pattern coordinates are made.
 *  uv          the model's own UVs (valid, evenly scaled)
 *  box         each side projected flat (wooden boards and boxy parts: grain along the part)
 *  upholstery  one sheet of fabric draped over the part: planar on its main face (straight stripes), continued over
 *              rounded borders and down the sides by the extra length the fabric travels there (drapeFields)
 *  cylinder    around a round part (arc length × height), one seam at the back */
export type Projection = "uv" | "box" | "upholstery" | "cylinder";

type Attr = BufferAttribute | InterleavedBufferAttribute;
type Range = { start: number; count: number };

/** The part's surface in metres, its split vertices welded (a UV or normal split is not a gap in the fabric). */
type Surface = {
  n: number; // welded vertices
  pos: Float64Array; // welded positions, metres
  tris: Int32Array; // triangles in welded ids
  corners: Int32Array; // the same triangles in the geometry's own vertex ids
  first: Int32Array; // welded vertex → its triangles (CSR)
  around: Int32Array;
  normal: Float64Array; // unit normal per triangle
  area: Float64Array;
  weld: Int32Array; // geometry vertex → welded id (-1: not in the range)
};

function cornerOf(index: BufferAttribute | null, i: number) {
  return index ? index.getX(i) : i;
}

const surfaces = new WeakMap<BufferGeometry, Map<string, Surface>>();

function surface(geometry: BufferGeometry, range: Range, scale: Vector3): Surface {
  const key = `${range.start}:${range.count}:${scale.toArray().map((x) => x.toFixed(5))}`;
  const byKey = surfaces.get(geometry) ?? new Map<string, Surface>();
  surfaces.set(geometry, byKey);
  const hit = byKey.get(key);
  if (hit) return hit;
  const pos = geometry.getAttribute("position") as Attr;
  const index = geometry.getIndex();
  const total = index ? index.count : pos.count;
  const end = Math.min(range.start + range.count, total);
  const m = Math.max(0, Math.floor((end - range.start) / 3));
  // Weld by position (to a tenth of a millimetre).
  const weld = new Int32Array(pos.count).fill(-1);
  const keyOf = new Map<string, number>();
  const xyz: number[] = [];
  const corners = new Int32Array(m * 3);
  const tris = new Int32Array(m * 3);
  for (let t = 0; t < m; t++) {
    for (let k = 0; k < 3; k++) {
      const v = cornerOf(index, range.start + t * 3 + k);
      corners[t * 3 + k] = v;
      if (weld[v] < 0) {
        const x = pos.getX(v) * scale.x, y = pos.getY(v) * scale.y, z = pos.getZ(v) * scale.z;
        const q = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
        let id = keyOf.get(q);
        if (id === undefined) {
          id = xyz.length / 3;
          keyOf.set(q, id);
          xyz.push(x, y, z);
        }
        weld[v] = id;
      }
      tris[t * 3 + k] = weld[v];
    }
  }
  const n = xyz.length / 3;
  const p = Float64Array.from(xyz);
  const count = new Int32Array(n + 1);
  for (let i = 0; i < tris.length; i++) count[tris[i] + 1]++;
  for (let i = 0; i < n; i++) count[i + 1] += count[i];
  const first = Int32Array.from(count);
  const fill = Int32Array.from(count);
  const around = new Int32Array(tris.length);
  for (let t = 0; t < m; t++) for (let k = 0; k < 3; k++) around[fill[tris[t * 3 + k]]++] = t;
  const normal = new Float64Array(m * 3);
  const area = new Float64Array(m);
  for (let t = 0; t < m; t++) {
    const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    area[t] = len / 2;
    if (len > 0) {
      normal[t * 3] = nx / len;
      normal[t * 3 + 1] = ny / len;
      normal[t * 3 + 2] = nz / len;
    }
  }
  const s: Surface = { n, pos: p, tris, corners, first, around, normal, area, weld };
  byKey.set(key, s);
  return s;
}

/** The part's main face: the normal direction (±x, ±y, ±z) with the most area (a seat's top, a backrest's front),
 * where what is seen counts more: the top and the front (+z, a glTF model's front) are preferred, the underside never
 * chosen. A tufted front spreads its area over many directions; its flat back must not win and turn the sheet over. */
function mainDirection(s: Surface): { axis: 0 | 1 | 2; sign: 1 | -1 } {
  const areas = new Float64Array(6);
  for (let t = 0; t < s.area.length; t++) {
    const nx = s.normal[t * 3], ny = s.normal[t * 3 + 1], nz = s.normal[t * 3 + 2];
    const ax = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
    const axis = ax.indexOf(Math.max(...ax));
    areas[axis * 2 + ((axis === 0 ? nx : axis === 1 ? ny : nz) >= 0 ? 0 : 1)] += s.area[t];
  }
  const weight = [1, 1, 1.6, 0, 1.4, 1]; // +x −x +y −y +z −z
  const scored = Array.from(areas, (a, i) => a * weight[i]);
  const best = scored.indexOf(Math.max(...scored));
  return { axis: Math.floor(best / 2) as 0 | 1 | 2, sign: best % 2 === 0 ? 1 : -1 };
}

/** Area share of the surface turned more than 25° from every principal direction: rounded borders, domes, curves. */
export function curvedShare(geometry: BufferGeometry, range: Range, scale: Vector3): number {
  const s = surface(geometry, range, scale);
  let curved = 0, total = 0;
  for (let t = 0; t < s.area.length; t++) {
    const m = Math.max(Math.abs(s.normal[t * 3]), Math.abs(s.normal[t * 3 + 1]), Math.abs(s.normal[t * 3 + 2]));
    total += s.area[t];
    if (m < 0.906) curved += s.area[t];
  }
  return total > 0 ? curved / total : 0;
}

// ---------------------------------------------------------------- baking

type Layout = { uvs: Float32Array; clones: Int32Array; index: Uint32Array; source?: BufferGeometry };
const layouts = new WeakMap<BufferGeometry, Map<string, Layout>>();

/** Per-vertex coordinates (metres) baked into a copy of the geometry. Triangles across a seam (`jump` says where)
 * get their own vertices, so the pattern does not squeeze across it. */
function bake(geometry: BufferGeometry, range: Range, s: Surface, U: Float64Array, V: Float64Array, jump: (a: number, b: number, which: 0 | 1, size: number) => number | null): Layout {
  const pos = geometry.getAttribute("position") as Attr;
  const index = geometry.getIndex();
  const total = index ? index.count : pos.count;
  const corners = Uint32Array.from({ length: total }, (_, i) => cornerOf(index, i));
  const old = geometry.getAttribute("uv") as Attr | undefined;
  const uvs: number[] = [];
  for (let v = 0; v < pos.count; v++) {
    const w = s.weld[v];
    if (w >= 0) uvs.push(U[w], V[w]);
    else uvs.push(old ? old.getX(v) : 0, old ? old.getY(v) : 0);
  }
  const clones: number[] = [];
  const m = s.area.length;
  for (let t = 0; t < m; t++) {
    const ids = [s.tris[t * 3], s.tris[t * 3 + 1], s.tris[t * 3 + 2]];
    const values: [number, number][] = ids.map((w) => [U[w], V[w]]);
    const P = s.pos;
    const size = Math.max(...[0, 1, 2].map((k) => {
      const a = ids[k], b = ids[(k + 1) % 3];
      return Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    }));
    let changed = false;
    for (const which of [0, 1] as const) {
      // The corner the others are read relative to: the one nearest the centre line (least likely past the seam).
      const ref = [0, 1, 2].reduce((r, k) => (Math.abs(values[k][which]) < Math.abs(values[r][which]) ? k : r), 0);
      for (let k = 0; k < 3; k++) {
        if (k === ref) continue;
        const fixed = jump(values[ref][which], values[k][which], which, size);
        if (fixed !== null) {
          values[k][which] = fixed;
          changed = true;
        }
      }
    }
    if (!changed) continue;
    for (let k = 0; k < 3; k++) {
      const v = s.corners[t * 3 + k];
      const w = ids[k];
      if (values[k][0] === U[w] && values[k][1] === V[w]) continue;
      clones.push(v);
      uvs.push(values[k][0], values[k][1]);
      corners[range.start + t * 3 + k] = pos.count + clones.length - 1;
    }
  }
  return { uvs: Float32Array.from(uvs), clones: Int32Array.from(clones), index: corners };
}

function build(geometry: BufferGeometry, layout: Layout, tile: number): BufferGeometry {
  const pos = geometry.getAttribute("position") as Attr;
  const count = pos.count + layout.clones.length;
  const out = new BufferGeometry();
  for (const [name, attr] of Object.entries(geometry.attributes) as [string, Attr][]) {
    if (name === "uv") continue;
    const size = attr.itemSize;
    const data = new Float32Array(count * size);
    for (let v = 0; v < count; v++) {
      const src = v < pos.count ? v : layout.clones[v - pos.count];
      for (let k = 0; k < size; k++) data[v * size + k] = k === 0 ? attr.getX(src) : k === 1 ? attr.getY(src) : k === 2 ? attr.getZ(src) : attr.getW(src);
    }
    out.setAttribute(name, new BufferAttribute(data, size));
  }
  const uv = new Float32Array(layout.uvs.length);
  const inside = new Uint8Array(count);
  for (let i = 0; i < layout.index.length; i++) inside[layout.index[i]] = 1;
  for (let v = 0; v < count; v++) {
    // Metres → tiles; vertices of other material groups keep their own UVs.
    const k = v < pos.count && geometry.getAttribute("uv") && !inside[v] ? 1 : 1 / tile;
    uv[v * 2] = layout.uvs[v * 2] * k;
    uv[v * 2 + 1] = layout.uvs[v * 2 + 1] * k;
  }
  out.setAttribute("uv", new BufferAttribute(uv, 2));
  out.setIndex(new BufferAttribute(Uint32Array.from(layout.index), 1));
  for (const group of geometry.groups) out.addGroup(group.start, group.count, group.materialIndex);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

function cached(geometry: BufferGeometry, key: string, make: () => Layout): Layout {
  const byKey = layouts.get(geometry) ?? new Map<string, Layout>();
  layouts.set(geometry, byKey);
  const hit = byKey.get(key);
  if (hit) return hit;
  const layout = make();
  byKey.set(key, layout);
  return layout;
}

// ---------------------------------------------------------------- upholstery

/** The two directions a pattern runs on the main face, read the right way round when that face is looked at (so a
 * print is not mirrored): [axis, sign] for u (across) and v (up the face). */
function faceAxes(axis: 0 | 1 | 2, sign: 1 | -1): [[0 | 1 | 2, number], [0 | 1 | 2, number]] {
  if (axis === 1) return [[0, 1], [2, -sign]]; // top seen from above (front at the bottom), underside from below
  if (axis === 2) return [[0, sign], [1, 1]]; // front seen from the front, back from behind
  return [[2, -sign], [1, 1]]; // sides seen from their side
}

/** The fabric as one sheet draped over the part (see Projection). UV in tiles of `tile` metres; the layout is cached
 * per geometry, range and size. */
export function upholsteryProject(geometry: BufferGeometry, range: Range, scale: Vector3, tile: number): BufferGeometry {
  const key = `drape:${range.start}:${range.count}:${scale.toArray().map((x) => x.toFixed(5))}`;
  const layout = cached(geometry, key, () => {
    const { s, U, V } = drapeFields(geometry, range, scale);
    return bake(geometry, range, s, U, V, () => null);
  });
  return build(geometry, layout, tile);
}

const FLAT = 0.97; // normals within ~14° of the main direction: the face itself (a domed seat top included)
const MAX_SLOPE_GAIN = 3; // under the part (hidden) the extra length would grow without bound

/** The draped sheet's coordinates (metres, per welded vertex).
 *  On the main face they are its plain planar coordinates: stripes there are straight and evenly spaced whatever the
 *  triangles look like. Where the surface turns away (a rounded border, a side), each point is moved outwards, along
 *  the smoothed direction the surface faces, by the extra length the fabric travels to reach it: per unit of drop
 *  that is tan(θ/2) (θ: how far the surface has turned), which is the arc length over a rounded edge, one for one on
 *  a vertical side and nothing on the top. That length is accumulated downwards over the surface from the main face,
 *  so the coordinates continue without a seam from the top over the border, and a stripe runs straight down it. */
export function drapeFields(geometry: BufferGeometry, range: Range, scale: Vector3): { s: Surface; U: Float64Array; V: Float64Array } {
  const s = surface(geometry, range, scale);
  const { axis, sign } = mainDirection(s);
  const [[ua, us], [va, vs]] = faceAxes(axis, sign);
  const n = s.n, P = s.pos;
  // Vertex normals of the welded surface (area-weighted), so split copies of a vertex agree.
  const vn = new Float64Array(n * 3);
  for (let t = 0; t < s.area.length; t++) {
    for (let k = 0; k < 3; k++) {
      const w = s.tris[t * 3 + k];
      for (let c = 0; c < 3; c++) vn[w * 3 + c] += s.normal[t * 3 + c] * s.area[t];
    }
  }
  for (let v = 0; v < n; v++) {
    const l = Math.hypot(vn[v * 3], vn[v * 3 + 1], vn[v * 3 + 2]) || 1;
    for (let c = 0; c < 3; c++) vn[v * 3 + c] /= l;
  }
  // The outward direction across the main face (its two in-plane components), smoothed over the neighbours: a
  // generated mesh's small bumps must not bend the stripes on the borders.
  let du = new Float64Array(n), dv = new Float64Array(n);
  for (let v = 0; v < n; v++) {
    du[v] = vn[v * 3 + ua];
    dv[v] = vn[v * 3 + va];
  }
  for (let it = 0; it < 12; it++) {
    const su = Float64Array.from(du), sv = Float64Array.from(dv), cnt = new Float64Array(n).fill(1);
    for (let t = 0; t < s.area.length; t++) {
      const a = s.tris[t * 3], b = s.tris[t * 3 + 1], c = s.tris[t * 3 + 2];
      const mu = (du[a] + du[b] + du[c]) / 3, mv = (dv[a] + dv[b] + dv[c]) / 3;
      for (const w of [a, b, c]) {
        su[w] += mu;
        sv[w] += mv;
        cnt[w]++;
      }
    }
    du = su.map((x, v) => x / cnt[v]);
    dv = sv.map((x, v) => x / cnt[v]);
  }
  for (let v = 0; v < n; v++) {
    const l = Math.hypot(du[v], dv[v]);
    du[v] = l > 1e-6 ? du[v] / l : 0;
    dv[v] = l > 1e-6 ? dv[v] / l : 0;
  }
  // The extra length, accumulated downwards from the main face (vertices in order of height).
  const h = new Float64Array(n);
  const cos = new Float64Array(n);
  for (let v = 0; v < n; v++) {
    h[v] = sign * P[v * 3 + axis];
    cos[v] = Math.max(-1, Math.min(1, sign * vn[v * 3 + axis]));
  }
  const gain = (c: number) => Math.min(MAX_SLOPE_GAIN, Math.sqrt(Math.max(0, 1 - c) / Math.max(1e-6, 1 + c))); // tan(θ/2)
  const order = Array.from({ length: n }, (_, v) => v).sort((x, y) => h[y] - h[x]);
  const g = new Float64Array(n).fill(Infinity);
  for (const v of order) {
    if (cos[v] > FLAT) {
      g[v] = 0;
      continue;
    }
    let best = Infinity;
    for (let i = s.first[v]; i < s.first[v + 1]; i++) {
      const t = s.around[i];
      for (let k = 0; k < 3; k++) {
        const u = s.tris[t * 3 + k];
        if (u === v || !Number.isFinite(g[u]) || h[u] < h[v]) continue;
        best = Math.min(best, g[u] + (h[u] - h[v]) * gain((cos[u] + cos[v]) / 2));
      }
    }
    g[v] = Number.isFinite(best) ? best : 0;
  }
  const U = new Float64Array(n), V = new Float64Array(n);
  for (let v = 0; v < n; v++) {
    U[v] = us * (P[v * 3 + ua] + du[v] * g[v]);
    V[v] = vs * (P[v * 3 + va] + dv[v] * g[v]);
  }
  return { s, U, V };
}

// ---------------------------------------------------------------- cylinder

/** A round part: its long axis and how round it is around it (a leg, a bolster, a round seat's side). */
export function cylinderAxis(geometry: BufferGeometry, range: Range, scale: Vector3): { axis: 0 | 1 | 2; centre: [number, number] } | null {
  const s = surface(geometry, range, scale);
  if (s.n < 12) return null;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < s.n; v++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], s.pos[v * 3 + a]); hi[a] = Math.max(hi[a], s.pos[v * 3 + a]); }
  const size = [0, 1, 2].map((a) => hi[a] - lo[a]);
  const axis = size.indexOf(Math.max(...size)) as 0 | 1 | 2;
  const [p, q] = [0, 1, 2].filter((a) => a !== axis);
  const ratio = size[p] / size[q];
  if (!(ratio > 0.8 && ratio < 1.25)) return null;
  const centre: [number, number] = [(lo[p] + hi[p]) / 2, (lo[q] + hi[q]) / 2];
  let sum = 0, sum2 = 0;
  for (let v = 0; v < s.n; v++) {
    const r = Math.hypot(s.pos[v * 3 + p] - centre[0], s.pos[v * 3 + q] - centre[1]);
    sum += r;
    sum2 += r * r;
  }
  const mean = sum / s.n;
  const cv = Math.sqrt(Math.max(0, sum2 / s.n - mean * mean)) / (mean || 1);
  let side = 0, total = 0;
  for (let t = 0; t < s.area.length; t++) {
    total += s.area[t];
    if (Math.abs(s.normal[t * 3 + axis]) < 0.35) side += s.area[t];
  }
  return cv < 0.1 && side / (total || 1) > 0.6 ? { axis, centre } : null;
}

/** Around a round part: arc length × height, one seam where the angle wraps. */
export function cylinderProject(geometry: BufferGeometry, range: Range, scale: Vector3, tile: number, round: { axis: 0 | 1 | 2; centre: [number, number] }): BufferGeometry {
  const key = `cyl:${range.start}:${range.count}:${scale.toArray().map((x) => x.toFixed(5))}`;
  const layout = cached(geometry, key, () => {
    const s = surface(geometry, range, scale);
    const [p, q] = [0, 1, 2].filter((a) => a !== round.axis);
    let rSum = 0;
    for (let v = 0; v < s.n; v++) rSum += Math.hypot(s.pos[v * 3 + p] - round.centre[0], s.pos[v * 3 + q] - round.centre[1]);
    const radius = rSum / s.n;
    const U = new Float64Array(s.n), V = new Float64Array(s.n);
    for (let v = 0; v < s.n; v++) {
      // Clockwise as seen along the axis, so the fabric reads the right way round from outside (not mirrored).
      U[v] = -Math.atan2(s.pos[v * 3 + q] - round.centre[1], s.pos[v * 3 + p] - round.centre[0]) * radius;
      V[v] = s.pos[v * 3 + round.axis];
    }
    const lap = 2 * Math.PI * radius;
    return bake(geometry, range, s, U, V, (ref, other, which) => (which === 0 && Math.abs(other - ref) > lap / 2 ? other + Math.sign(ref - other) * lap : null));
  });
  return build(geometry, layout, tile);
}

// ---------------------------------------------------------------- choice and measurement

/** The projection a pattern gets when the person has not chosen one: wood as boards (box: grain along each board),
 * a round part around it, a rounded soft part (seats, cushions, padded backs, mattresses: curved borders) as one
 * draped sheet of fabric, and a flat-faced or boxy part per side (the box projection unfolds its sides so the pattern runs
 * on over a sharp edge) or on its own UVs when they are good. */
export function autoProjection(geometry: BufferGeometry, range: Range, scale: Vector3, opts: { wood: boolean; uvValid: boolean; uploaded: boolean }): Projection {
  if (opts.wood) return "box";
  if (cylinderAxis(geometry, range, scale)) return "cylinder";
  if (curvedShare(geometry, range, scale) >= 0.08) return "upholstery";
  return opts.uvValid && !opts.uploaded ? "uv" : "box";
}

/** How much a layout distorts the fabric, area-weighted: stretch (90th percentile of the largest/smallest singular
 * value of the surface → UV map, 1 = none), scale spread (area ratio's spread), and flipped share (mirrored triangles). For tests
 * and the debug view. */
export function uvDistortion(geometry: BufferGeometry, range: Range, scale: Vector3, keep: (t: number, normal: [number, number, number], centre: [number, number, number]) => boolean = () => true): { stretch: number; scaleSpread: number; flipped: number } {
  const pos = geometry.getAttribute("position") as Attr;
  const uv = geometry.getAttribute("uv") as Attr;
  const index = geometry.getIndex();
  const total = index ? index.count : pos.count;
  const end = Math.min(range.start + range.count, total);
  const ratios: number[] = [];
  const stretches: { s: number; w: number }[] = [];
  let flipped = 0, all = 0;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = range.start, t = 0; i + 2 < end; i += 3, t++) {
    const ia = cornerOf(index, i), ib = cornerOf(index, i + 1), ic = cornerOf(index, i + 2);
    a.fromBufferAttribute(pos, ia).multiply(scale);
    b.fromBufferAttribute(pos, ib).multiply(scale);
    c.fromBufferAttribute(pos, ic).multiply(scale);
    const e1 = b.clone().sub(a), e2 = c.clone().sub(a);
    const nrm = e1.clone().cross(e2);
    const area3 = nrm.length() / 2;
    if (area3 < 1e-12) continue;
    nrm.normalize();
    if (!keep(t, [nrm.x, nrm.y, nrm.z], [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3])) continue;
    // Triangle in its own plane: x along e1.
    const x1 = e1.length();
    const x2 = e2.dot(e1) / x1;
    const y2 = Math.sqrt(Math.max(0, e2.lengthSq() - x2 * x2));
    const du1 = uv.getX(ib) - uv.getX(ia), dv1 = uv.getY(ib) - uv.getY(ia);
    const du2 = uv.getX(ic) - uv.getX(ia), dv2 = uv.getY(ic) - uv.getY(ia);
    // Jacobian J = [du/dx du/dy; dv/dx dv/dy] from the two edges.
    const j11 = du1 / x1, j21 = dv1 / x1;
    const j12 = (du2 - j11 * x2) / y2, j22 = (dv2 - j21 * x2) / y2;
    const det = j11 * j22 - j12 * j21;
    const fro = j11 * j11 + j12 * j12 + j21 * j21 + j22 * j22;
    const disc = Math.sqrt(Math.max(0, fro * fro / 4 - det * det));
    const s1 = Math.sqrt(fro / 2 + disc), s2 = Math.sqrt(Math.max(1e-18, fro / 2 - disc));
    all += area3;
    if (det < 0) flipped += area3;
    stretches.push({ s: s1 / s2, w: area3 });
    ratios.push(Math.abs(det));
  }
  stretches.sort((p, q) => p.s - q.s);
  let acc = 0, median = 1;
  for (const st of stretches) {
    acc += st.w;
    if (acc >= all * 0.9) {
      median = st.s;
      break;
    }
  }
  ratios.sort((p, q) => p - q);
  const pick = (f: number) => ratios[Math.min(ratios.length - 1, Math.floor(f * ratios.length))] ?? 1;
  return { stretch: median, scaleSpread: pick(0.9) / Math.max(pick(0.1), 1e-12), flipped: all ? flipped / all : 0 };
}
