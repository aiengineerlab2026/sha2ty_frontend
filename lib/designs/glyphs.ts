/** Text and shapes as outlines: the browser draws the text (so Arabic is shaped and joined, and mixed text is put in
 * the right order, by the same engine that shows it on screen), and the drawing is traced back into closed outlines
 * with their holes (the inside of an "o", the eye of a "ه"). Outlines make real geometry: extruded (raised letters,
 * a lamp body) or cut out (a name through a lamp). Pure tracing here; the drawing needs a canvas (drawText). */

export type Pt = [number, number];
export type Loop = Pt[];
/** One solid region: its outline and the holes in it. */
export type Outline = { outer: Loop; holes: Loop[] };

/** Signed area: positive counter-clockwise (y up). */
export function area(loop: Loop): number {
  let s = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) s += (loop[j][0] - loop[i][0]) * (loop[j][1] + loop[i][1]);
  return s / 2;
}

export function inside(p: Pt, loop: Loop): boolean {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i];
    const [xj, yj] = loop[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The closed boundaries of the inked pixels (marching squares on a 0–255 coverage map, edges placed by
 * interpolation for smooth curves). y grows downwards as in the image. The map is read as padded by one empty pixel,
 * so every boundary closes. */
export function traceLoops(alpha: ArrayLike<number>, w: number, h: number, threshold = 128): Loop[] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : alpha[y * w + x]);
  const segs = new Map<string, [string, Pt]>(); // start key → [end key, end point]
  const key = (p: Pt) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
  const lerp = (a: number, b: number) => (a === b ? 0.5 : Math.min(1, Math.max(0, (threshold - a) / (b - a))));
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const c = (tl >= threshold ? 8 : 0) | (tr >= threshold ? 4 : 0) | (br >= threshold ? 2 : 0) | (bl >= threshold ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const top: Pt = [x + lerp(tl, tr), y];
      const right: Pt = [x + 1, y + lerp(tr, br)];
      const bottom: Pt = [x + lerp(bl, br), y + 1];
      const left: Pt = [x, y + lerp(tl, bl)];
      // Each segment goes with the inked side on its left (consistent winding: outers one way, holes the other).
      const add = (a: Pt, b: Pt) => segs.set(key(a), [key(b), b]);
      switch (c) {
        case 1: add(left, bottom); break;
        case 2: add(bottom, right); break;
        case 3: add(left, right); break;
        case 4: add(right, top); break;
        case 5: add(left, top); add(right, bottom); break; // saddle: two separate corners
        case 6: add(bottom, top); break;
        case 7: add(left, top); break;
        case 8: add(top, left); break;
        case 9: add(top, bottom); break;
        case 10: add(top, right); add(bottom, left); break;
        case 11: add(top, right); break;
        case 12: add(right, left); break;
        case 13: add(right, bottom); break;
        case 14: add(bottom, left); break;
      }
    }
  }
  const points = new Map<string, Pt>();
  for (const [, [k, p]] of segs) points.set(k, p);
  const loops: Loop[] = [];
  const seen = new Set<string>();
  for (const start of segs.keys()) {
    if (seen.has(start)) continue;
    const loop: Loop = [];
    let k: string | undefined = start;
    while (k && !seen.has(k)) {
      seen.add(k);
      const p = points.get(k);
      if (p) loop.push(p);
      k = segs.get(k)?.[0];
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/** Fewer points, the same shape within `tolerance` (Ramer–Douglas–Peucker on a closed loop). */
export function simplify(loop: Loop, tolerance: number): Loop {
  if (loop.length < 8) return loop;
  const rdp = (pts: Pt[]): Pt[] => {
    let worst = 0, at = 0;
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / len;
      if (d > worst) [worst, at] = [d, i];
    }
    return worst > tolerance ? [...rdp(pts.slice(0, at + 1)).slice(0, -1), ...rdp(pts.slice(at))] : [a, b];
  };
  // Split the ring at its farthest point from the first, so both halves are open polylines.
  let far = 0, dist = -1;
  for (let i = 1; i < loop.length; i++) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
    if (d > dist) [dist, far] = [d, i];
  }
  const out = [...rdp(loop.slice(0, far + 1)).slice(0, -1), ...rdp([...loop.slice(far), loop[0]]).slice(0, -1)];
  return out.length >= 3 ? out : loop;
}

/** Loops grouped into solid regions: a loop inside an even number of others is an outline, inside an odd number a
 * hole in the smallest one around it (letters inside a counter, e.g. a dot in a ring, become outlines again). Every
 * outline is returned counter-clockwise and every hole clockwise (y up), as THREE.Shape expects. */
export function outlines(loops: Loop[]): Outline[] {
  const items = loops.filter((l) => Math.abs(area(l)) > 1e-9).map((l) => ({ l, a: Math.abs(area(l)), parents: [] as number[] }));
  items.forEach((it, i) => {
    items.forEach((other, j) => {
      if (i !== j && other.a > it.a && inside(it.l[0], other.l)) it.parents.push(j);
    });
  });
  const result = new Map<number, Outline>();
  const ccw = (l: Loop) => (area(l) > 0 ? l : [...l].reverse());
  const cw = (l: Loop) => (area(l) < 0 ? l : [...l].reverse());
  items.forEach((it, i) => {
    if (it.parents.length % 2 === 0) result.set(i, { outer: ccw(it.l), holes: [] });
  });
  items.forEach((it) => {
    if (it.parents.length % 2 === 1) {
      const parent = it.parents.reduce((best, j) => (items[j].a < items[best].a ? j : best), it.parents[0]);
      result.get(parent)?.holes.push(cw(it.l));
    }
  });
  return [...result.values()];
}

/** Image pixels to metres: y flipped (up), centred on the ink's box, scaled so `heightPx` pixels are `height` metres. */
export function toMetres(shapes: Outline[], heightPx: number, height: number): { shapes: Outline[]; width: number; height: number } {
  const all = shapes.flatMap((s) => s.outer);
  if (!all.length) return { shapes: [], width: 0, height: 0 };
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = height / heightPx;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const map = (l: Loop): Loop => l.map(([x, y]) => [(x - cx) * k, (cy - y) * k]);
  // Flipping y turns every loop over: outlines and holes swap winding back.
  const out = shapes.map((s) => ({ outer: [...map(s.outer)].reverse(), holes: s.holes.map((h) => [...map(h)].reverse()) }));
  return { shapes: out, width: (maxX - minX) * k, height: (maxY - minY) * k };
}

/** Is every point of `inner` inside `outer` and clear of its holes (a cut-out that fits inside the body)? */
export function fitsInside(inner: Outline, outer: Outline): boolean {
  return inner.outer.every((p) => inside(p, outer.outer) && !outer.holes.some((h) => inside(p, h)));
}
