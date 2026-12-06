import { BufferAttribute, BufferGeometry, Vector3, type InterleavedBufferAttribute } from "three";

/** How a part's pattern coordinates are made.
 *  uv          the model's own UVs (valid, evenly scaled)
 *  box         each side projected flat (wooden boards and boxy parts: grain along the part)
 *  upholstery  one continuous sheet of fabric over the part: distances measured ALONG the surface from two centre
 *              lines of its main face, so a stripe keeps its width as it rolls over a rounded border instead of
 *              restarting where the surface turns; the only seam is where the sheet meets itself on the hidden side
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

// ---------------------------------------------------------------- geodesic distance (fast marching on triangles)

/** Distance from a point C to a front that reached A at dA and B at dB, through the triangle ABC unfolded flat (the
 * front's virtual source on the far side of AB); Infinity when the straight path would not cross AB. */
function through(s: Surface, a: number, dA: number, b: number, dB: number, c: number): number {
  const p = s.pos;
  const ab = Math.hypot(p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]);
  const ac = Math.hypot(p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]);
  const bc = Math.hypot(p[c * 3] - p[b * 3], p[c * 3 + 1] - p[b * 3 + 1], p[c * 3 + 2] - p[b * 3 + 2]);
  if (ab < 1e-12) return Infinity;
  const cx = (ac * ac + ab * ab - bc * bc) / (2 * ab);
  const cy2 = ac * ac - cx * cx;
  if (cy2 <= 0) return Infinity;
  const cy = Math.sqrt(cy2);
  const sx = (dA * dA + ab * ab - dB * dB) / (2 * ab);
  const sy2 = dA * dA - sx * sx;
  if (sy2 < 0) return Infinity;
  const sy = -Math.sqrt(sy2);
  const k = -sy / (cy - sy);
  const xi = sx + k * (cx - sx);
  if (xi < 0 || xi > ab) return Infinity;
  return Math.hypot(cx - sx, cy - sy);
}

class Heap {
  private keys: number[] = [];
  private ids: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, id: number) {
    const k = this.keys, d = this.ids;
    k.push(key);
    d.push(id);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [d[p], d[i]] = [d[i], d[p]];
      i = p;
    }
  }
  pop(): number {
    const k = this.keys, d = this.ids;
    const top = d[0];
    const lk = k.pop()!, ld = d.pop()!;
    if (k.length) {
      k[0] = lk;
      d[0] = ld;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [d[m], d[i]] = [d[i], d[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Geodesic distance over the surface from seed vertices (their starting distances), fast-marching: each vertex is
 * reached by the shortest edge path or, better, straight across an already reached triangle. Unreached: Infinity. */
function march(s: Surface, seeds: Map<number, number>): Float64Array {
  const d = new Float64Array(s.n).fill(Infinity);
  const done = new Uint8Array(s.n);
  const heap = new Heap();
  const p = s.pos;
  for (const [v, dist] of seeds) {
    d[v] = dist;
    heap.push(dist, v);
  }
  while (heap.size) {
    const v = heap.pop();
    if (done[v]) continue;
    done[v] = 1;
    for (let i = s.first[v]; i < s.first[v + 1]; i++) {
      const t = s.around[i];
      const tv = [s.tris[t * 3], s.tris[t * 3 + 1], s.tris[t * 3 + 2]];
      for (const w of tv) {
        if (w === v || done[w]) continue;
        const o = tv.find((x) => x !== v && x !== w) ?? v;
        let cand = d[v] + Math.hypot(p[w * 3] - p[v * 3], p[w * 3 + 1] - p[v * 3 + 1], p[w * 3 + 2] - p[v * 3 + 2]);
        if (o !== v && o !== w && done[o]) cand = Math.min(cand, through(s, o, d[o], v, d[v], w));
        if (cand < d[w] - 1e-12) {
          d[w] = cand;
          heap.push(cand, w);
        }
      }
    }
  }
  return d;
}

/** Signed geodesic distance over the surface from the line where it crosses the plane `coord[axis] = at` (on the
 * triangles `seeded` allows): the distance is measured along the surface (one march), its sign is the side of the
 * plane (a race between two marches would let rounding errors pick a side where both are nearly equally far). */
function signedDistance(s: Surface, axis: 0 | 1 | 2, at: number, flip: number, seeded: (t: number) => boolean): Float64Array {
  const p = s.pos;
  const seeds = new Map<number, number>();
  const seed = (v: number, dist: number) => {
    if (!(dist >= (seeds.get(v) ?? Infinity))) seeds.set(v, dist);
  };
  for (let t = 0; t < s.area.length; t++) {
    if (!seeded(t)) continue;
    for (let k = 0; k < 3; k++) {
      const a = s.tris[t * 3 + k], b = s.tris[t * 3 + ((k + 1) % 3)];
      const fa = p[a * 3 + axis] - at, fb = p[b * 3 + axis] - at;
      if (fa * fb > 0 || fa === fb) continue;
      const f = fa / (fa - fb);
      const len = Math.hypot(p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]);
      seed(a, f * len);
      seed(b, (1 - f) * len);
    }
  }
  const d = march(s, seeds);
  const out = new Float64Array(s.n);
  for (let v = 0; v < s.n; v++) {
    const side = p[v * 3 + axis] - at >= 0 ? 1 : -1;
    // An island the line never crosses: its flat distance from the plane.
    out[v] = (Number.isFinite(d[v]) ? side * d[v] : p[v * 3 + axis] - at) * flip;
  }
  return out;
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

/** The fabric as one continuous sheet over the part (see Projection). UV in tiles of `tile` metres; the result is
 * cached per geometry, range and size. */
export function upholsteryProject(geometry: BufferGeometry, range: Range, scale: Vector3, tile: number): BufferGeometry {
  const key = `uph:${range.start}:${range.count}:${scale.toArray().map((x) => x.toFixed(5))}`;
  const layout = cached(geometry, key, () => {
    // The distance from a centre line has a crease along it (|x|): a big triangle across that line would fold the
    // fabric inside itself. Triangles crossing the two centre planes are split flat along them first (the part's
    // shape is unchanged; only a part with one material, where the split cannot shift other groups).
    const base = surface(geometry, range, scale);
    const { axis, sign } = mainDirection(base);
    const [[ua], [va]] = faceAxes(axis, sign);
    const centre = mainCentre(base, axis, sign);
    // Which group is being covered (or the whole geometry); anything else is left as it is.
    const total = geometry.index ? geometry.index.count : geometry.getAttribute("position").count;
    const keep = geometry.groups.length ? geometry.groups.findIndex((gr) => gr.start === range.start && gr.count === range.count) : null;
    const whole = range.start === 0 && range.count >= total;
    // Only a coarse mesh needs it (its median edge over a 30th of the part); in a dense one the crease falls inside
    // triangles too small to show it.
    const edges: number[] = [];
    for (let t = 0; t < base.area.length; t += Math.max(1, Math.floor(base.area.length / 4000))) {
      const a = base.tris[t * 3], b = base.tris[t * 3 + 1];
      edges.push(Math.hypot(base.pos[a * 3] - base.pos[b * 3], base.pos[a * 3 + 1] - base.pos[b * 3 + 1], base.pos[a * 3 + 2] - base.pos[b * 3 + 2]));
    }
    edges.sort((x, y) => x - y);
    const span = [0, 1, 2].map((q) => {
      let lo = Infinity, hi = -Infinity;
      for (let v = 0; v < base.n; v++) { lo = Math.min(lo, base.pos[v * 3 + q]); hi = Math.max(hi, base.pos[v * 3 + q]); }
      return hi - lo;
    });
    const coarse = (edges[edges.length >> 1] ?? 0) > Math.hypot(...span) / 30;
    let g = geometry, r = range;
    if (coarse && (keep !== -1 || whole)) {
      const m = editable(geometry);
      cutAt(m, ua, centre[ua], scale);
      cutAt(m, va, centre[va], scale);
      const done = rebuilt(m, geometry.groups, keep === null || keep === -1 ? null : keep);
      g = done.geometry;
      r = keep === null || keep === -1 ? { start: 0, count: g.index!.count } : done.range;
    }
    const { s, U, V } = upholsteryFields(g, r, scale);
    // A seam: two corners of one triangle on opposite sides of a centre line, both well beyond the triangle's own
    // size from it (the sheet meeting itself under the part). The far corner is read as continuing the near one's side.
    const layout = bake(g, r, s, U, V, (ref, other, _which, size) => (Math.sign(ref) !== Math.sign(other) && Math.min(Math.abs(ref), Math.abs(other)) > 1.5 * size ? Math.sign(ref) * Math.abs(other) : null));
    return { ...layout, source: g };
  });
  return build(layout.source ?? geometry, layout, tile);
}

/** The middle of the main face's extent (metres). */
function mainCentre(s: Surface, axis: 0 | 1 | 2, sign: number): number[] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const widen = (w: number) => {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], s.pos[w * 3 + a]);
      hi[a] = Math.max(hi[a], s.pos[w * 3 + a]);
    }
  };
  for (let t = 0; t < s.area.length; t++) if (s.normal[t * 3 + axis] * sign > 0.3) for (let k = 0; k < 3; k++) widen(s.tris[t * 3 + k]);
  if (!Number.isFinite(lo[0])) for (let v = 0; v < s.n; v++) widen(v);
  return [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2);
}

type Mesh = { attrs: { name: string; size: number; data: number[] }[]; tris: number[]; group: number[]; count: number };

function editable(geometry: BufferGeometry): Mesh {
  const pos = geometry.getAttribute("position") as Attr;
  const attrs = (Object.entries(geometry.attributes) as [string, Attr][]).map(([name, attr]) => {
    const data: number[] = [];
    for (let v = 0; v < attr.count; v++) for (let k = 0; k < attr.itemSize; k++) data.push(k === 0 ? attr.getX(v) : k === 1 ? attr.getY(v) : k === 2 ? attr.getZ(v) : attr.getW(v));
    return { name, size: attr.itemSize, data };
  });
  const tris = geometry.index ? Array.from(geometry.index.array as ArrayLike<number>) : Array.from({ length: pos.count }, (_, i) => i);
  const group = new Array<number>(tris.length / 3).fill(0);
  geometry.groups.forEach((g, gi) => {
    for (let i = g.start; i < Math.min(g.start + g.count, tris.length); i += 3) group[i / 3] = gi;
  });
  return { attrs, tris, group, count: pos.count };
}

function midpoint(m: Mesh, cache: Map<string, number>, a: number, b: number, t: number): number {
  const key = a < b ? `${a},${b},${t}` : `${b},${a},${1 - t}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  for (const attr of m.attrs) for (let k = 0; k < attr.size; k++) attr.data.push(attr.data[a * attr.size + k] * (1 - t) + attr.data[b * attr.size + k] * t);
  cache.set(key, m.count);
  return m.count++;
}

/** Every triangle crossing a plane (coord[axis] = at, metres) cut along it into flat triangles. */
function cutAt(m: Mesh, axis: 0 | 1 | 2, at: number, scale: Vector3): void {
  const pos = m.attrs.find((x) => x.name === "position")!;
  const k = axis === 0 ? scale.x : axis === 1 ? scale.y : scale.z;
  const f = (v: number) => pos.data[v * 3 + axis] * k - at;
  const cache = new Map<string, number>();
  const point = (a: number, b: number) => midpoint(m, cache, a, b, f(a) / (f(a) - f(b)));
  const tris: number[] = [], group: number[] = [];
  for (let i = 0; i < m.tris.length; i += 3) {
    const tri = [m.tris[i], m.tris[i + 1], m.tris[i + 2]];
    const g = m.group[i / 3];
    const add = (...t: number[]) => {
      tris.push(...t);
      for (let n = 0; n < t.length / 3; n++) group.push(g);
    };
    const side = tri.map((v) => Math.sign(f(v)));
    if (!(side.includes(1) && side.includes(-1))) {
      add(...tri);
      continue;
    }
    const lone = [0, 1, 2].find((q) => side[q] !== 0 && side[(q + 1) % 3] !== side[q] && side[(q + 2) % 3] !== side[q]);
    if (lone === undefined) {
      const on = side.indexOf(0);
      const [a, b, c] = [tri[on], tri[(on + 1) % 3], tri[(on + 2) % 3]];
      const p = point(b, c);
      add(a, b, p, a, p, c);
      continue;
    }
    const [a, b, c] = [tri[lone], tri[(lone + 1) % 3], tri[(lone + 2) % 3]];
    const p = side[(lone + 1) % 3] === 0 ? b : point(a, b);
    const q = side[(lone + 2) % 3] === 0 ? c : point(a, c);
    add(a, p, q);
    if (p !== b && q !== c) add(p, b, c, p, c, q);
    else if (p !== b) add(p, b, c);
    else if (q !== c) add(b, c, q);
  }
  m.tris = tris;
  m.group = group;
}

/** The mesh as a geometry again, its triangles ordered by group (the groups rebuilt), and the new range of the
 * group `keep` (or the whole). */
function rebuilt(m: Mesh, groups: { materialIndex?: number }[], keep: number | null): { geometry: BufferGeometry; range: Range } {
  const out = new BufferGeometry();
  for (const attr of m.attrs) out.setAttribute(attr.name, new BufferAttribute(Float32Array.from(attr.data), attr.size));
  const order: number[] = [];
  let range: Range = { start: 0, count: m.tris.length };
  const n = Math.max(1, groups.length);
  for (let g = 0; g < n; g++) {
    const start = order.length;
    for (let t = 0; t < m.group.length; t++) if (m.group[t] === g) order.push(m.tris[t * 3], m.tris[t * 3 + 1], m.tris[t * 3 + 2]);
    if (groups.length) out.addGroup(start, order.length - start, groups[g].materialIndex);
    if (keep === g) range = { start, count: order.length - start };
  }
  out.setIndex(new BufferAttribute(Uint32Array.from(order), 1));
  return { geometry: out, range };
}

/** The upholstery sheet's two coordinates (metres, per welded vertex). */
export function upholsteryFields(geometry: BufferGeometry, range: Range, scale: Vector3): { s: Surface; U: Float64Array; V: Float64Array } {
  const s = surface(geometry, range, scale);
  const { axis, sign } = mainDirection(s);
  const [[ua, us], [va, vs]] = faceAxes(axis, sign);
  // Centre lines through the middle of the main face, measured from everywhere but the underside: on a border the
  // distance is then from the line running down it (a stripe stays put), and the sheet meets itself only underneath.
  const seeded = (t: number) => s.normal[t * 3 + axis] * sign > -0.25;
  const centre = mainCentre(s, axis, sign);
  const U = signedDistance(s, ua, centre[ua], us, seeded);
  const V = signedDistance(s, va, centre[va], vs, seeded);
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
 * a round part around it, a rounded soft part seen from above (seats, cushions, mattresses: curved borders) as one
 * continuous sheet of fabric, and a flat-faced or boxy part per side (the box projection unfolds its sides so the pattern runs
 * on over a sharp edge) or on its own UVs when they are good. */
export function autoProjection(geometry: BufferGeometry, range: Range, scale: Vector3, opts: { wood: boolean; uvValid: boolean; uploaded: boolean }): Projection {
  if (opts.wood) return "box";
  if (cylinderAxis(geometry, range, scale)) return "cylinder";
  if (curvedShare(geometry, range, scale) >= 0.08 && seenFromAbove(geometry, range, scale)) return "upholstery";
  return opts.uvValid && !opts.uploaded ? "uv" : "box";
}

/** The part's main face is its top (a seat, cushion, mattress, ottoman). On tall padded panels with deep tufting
 * (headboards, some backrests) one sheet measured across the grooves bends the pattern, so those are not given it
 * automatically; the person can still choose it. */
export function seenFromAbove(geometry: BufferGeometry, range: Range, scale: Vector3): boolean {
  const { axis, sign } = mainDirection(surface(geometry, range, scale));
  return axis === 1 && sign === 1;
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
