/** Neon lettering: the single line a glass tube follows through each letter, found from the drawn letters (pure: no
 * DOM). The filled letters are thinned to a one-pixel skeleton (Zhang–Suen), the skeleton is walked into strokes
 * (from an end or a junction to the next one; a ring like "o" is one closed stroke), and each stroke is simplified. */

export type Pt = [number, number];
export type Stroke = { points: Pt[]; closed: boolean };

const N8: Pt[] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]]; // clockwise from north

/** Zhang–Suen thinning of the ink (alpha ≥ threshold): 1 on the skeleton, 0 elsewhere. */
export function thin(alpha: ArrayLike<number>, w: number, h: number, threshold = 128): Uint8Array {
  const img = new Uint8Array(w * h);
  for (let i = 0; i < img.length; i++) img[i] = alpha[i] >= threshold ? 1 : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : img[y * w + x]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of [0, 1]) {
      const drop: number[] = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!img[y * w + x]) continue;
          const p = N8.map(([dx, dy]) => at(x + dx, y + dy)); // p2..p9
          const b = p.reduce((s, v) => s + v, 0);
          if (b < 2 || b > 6) continue;
          let a = 0;
          for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) a++;
          if (a !== 1) continue;
          const [p2, , p4, , p6, , p8] = p;
          if (step === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          drop.push(y * w + x);
        }
      }
      for (const i of drop) img[i] = 0;
      if (drop.length) changed = true;
    }
  }
  return img;
}

/** The skeleton walked into strokes (pixel centres). Ends and junctions start strokes; what is left are rings. */
export function strokes(skel: Uint8Array, w: number, h: number, minLength = 3): Stroke[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && skel[y * w + x] === 1;
  const around = (i: number): number[] => {
    const x = i % w, y = (i - x) / w;
    // Mixed adjacency: a diagonal step only when no side step joins the two already (else every corner is a junction).
    return N8.filter(([dx, dy]) => on(x + dx, y + dy) && (!dx || !dy || (!on(x + dx, y) && !on(x, y + dy)))).map(([dx, dy]) => (y + dy) * w + x + dx);
  };
  const edge = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const used = new Set<string>();
  const pt = (i: number): Pt => [i % w, Math.floor(i / w)] as Pt;
  const out: Stroke[] = [];
  const pixels: number[] = [];
  for (let i = 0; i < skel.length; i++) if (skel[i]) pixels.push(i);
  const degree = new Map(pixels.map((i) => [i, around(i).length]));
  const node = (i: number) => degree.get(i) !== 2;
  const walk = (start: number, next: number) => {
    const path = [start];
    let prev = start, cur = next;
    used.add(edge(prev, cur));
    for (;;) {
      path.push(cur);
      if (node(cur) || cur === start) break;
      const step = around(cur).find((n) => n !== prev && !used.has(edge(cur, n)));
      if (step === undefined) break;
      used.add(edge(cur, step));
      prev = cur;
      cur = step;
    }
    return path;
  };
  for (const i of pixels) {
    if (!node(i)) continue;
    for (const n of around(i)) if (!used.has(edge(i, n))) {
      const path = walk(i, n);
      if (path.length >= minLength) out.push({ points: path.map(pt), closed: false });
    }
  }
  // Rings: every pixel has two neighbours, so none was a start.
  for (const i of pixels) {
    const n = around(i).find((m) => !used.has(edge(i, m)));
    if (n === undefined) continue;
    const path = walk(i, n);
    const ring = path[path.length - 1] === i;
    if (path.length >= minLength) out.push({ points: (ring ? path.slice(0, -1) : path).map(pt), closed: ring });
  }
  return out;
}

/** Fewer points on an open or closed line, none further than `tolerance` from it (Ramer–Douglas–Peucker). */
export function simplifyLine(points: Pt[], tolerance: number): Pt[] {
  if (points.length < 3) return points;
  const far = (a: Pt, b: Pt, p: Pt) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    return len < 1e-9 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
  };
  const rdp = (pts: Pt[]): Pt[] => {
    let worst = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = far(pts[0], pts[pts.length - 1], pts[i]);
      if (d > worst) { worst = d; at = i; }
    }
    return worst > tolerance ? [...rdp(pts.slice(0, at + 1)).slice(0, -1), ...rdp(pts.slice(at))] : [pts[0], pts[pts.length - 1]];
  };
  return rdp(points);
}

/** The strokes of drawn letters, in metres (one em of `emPx` pixels = `size`), centred on the ink, y up. */
export function neonStrokes(alpha: ArrayLike<number>, w: number, h: number, emPx: number, size: number): { strokes: Stroke[]; width: number; height: number } {
  const found = strokes(thin(alpha, w, h), w, h).map((s) => ({ ...s, points: simplifyLine(s.points, 0.8) }));
  const all = found.flatMap((s) => s.points);
  if (!all.length) return { strokes: [], width: 0, height: 0 };
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = size / emPx;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return {
    strokes: found.map((s) => ({ ...s, points: s.points.map(([x, y]) => [(x - cx) * k, (cy - y) * k] as Pt) })),
    width: (maxX - minX) * k,
    height: (maxY - minY) * k,
  };
}
