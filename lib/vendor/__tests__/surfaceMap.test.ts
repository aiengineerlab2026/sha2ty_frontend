import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, BufferGeometry, CylinderGeometry, Vector3 } from "three";
import { boxProject } from "../tiling";
import { autoProjection, curvedShare, cylinderAxis, cylinderProject, upholsteryProject, uvDistortion } from "../surfaceMap";

const one = new Vector3(1, 1, 1);
const all = (g: BufferGeometry) => ({ start: 0, count: g.index ? g.index.count : g.getAttribute("position").count });

/** A seat cushion as modelling tools make it: a box whose sides are separate grids (split vertices along every
 * edge), pushed out to a rounded box (radius r), so it has a flat top, a rounded front border and rounded corners. */
function cushion(w = 0.5, h = 0.08, d = 0.45, r = 0.035, seg = 24): BufferGeometry {
  const g = new BoxGeometry(w, h, d, seg, Math.max(4, seg / 3), seg);
  const pos = g.getAttribute("position");
  const inner = [w / 2 - r, h / 2 - r, d / 2 - r];
  const p = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const q = new Vector3(Math.max(-inner[0], Math.min(inner[0], p.x)), Math.max(-inner[1], Math.min(inner[1], p.y)), Math.max(-inner[2], Math.min(inner[2], p.z)));
    const out = p.clone().sub(q);
    if (out.lengthSq() > 0) q.add(out.normalize().multiplyScalar(r));
    pos.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g.translate(0.3, 0.45, -0.1); // somewhere in a model, not at the origin
}

/** UVs of vertices at the same place (split copies) on the visible sheet: the largest difference. A box projection
 * restarts the pattern where the surface turns; one continuous sheet does not. */
function visibleSeam(g: BufferGeometry, visible: (n: Vector3) => boolean): number {
  const pos = g.getAttribute("position"), uv = g.getAttribute("uv"), nrm = g.getAttribute("normal");
  const at = new Map<string, [number, number]>();
  let worst = 0;
  const n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nrm, i);
    if (!visible(n)) continue;
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    const here: [number, number] = [uv.getX(i), uv.getY(i)];
    const seen = at.get(key);
    if (seen) worst = Math.max(worst, Math.hypot(seen[0] - here[0], seen[1] - here[1]));
    else at.set(key, here);
  }
  return worst;
}

const fromAbove = (n: Vector3) => n.y > -0.3; // top, borders and the upper half of the rounding: what is seen

test("a rounded cushion is mapped as one sheet: no seam where the top turns into the front border", () => {
  const g = cushion();
  const tile = 0.1;
  const out = upholsteryProject(g, all(g), one, tile);
  assert.ok(visibleSeam(out, fromAbove) < 1e-5, "the pattern does not restart on the borders");
  const box = boxProject(g, all(g), one, tile, tile);
  assert.ok(visibleSeam(box, fromAbove) > 0.05, "a box projection does (what the fix is for)");
});

test("stripes keep their place across the cushion as they roll over the front border", () => {
  // u (across the stripes) is the distance from the centre line, measured along the surface; across the top, the
  // rounded front edge and the front face it is the same for the same x: a stripe runs straight down over the edge.
  const g = cushion();
  const tile = 0.1;
  const out = upholsteryProject(g, all(g), one, tile);
  const pos = out.getAttribute("position"), uv = out.getAttribute("uv"), nrm = out.getAttribute("normal");
  const n = new Vector3();
  const offsets: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nrm, i);
    const x = pos.getX(i) - 0.3;
    if (Math.abs(n.x) > 0.2 || Math.abs(x) > 0.2 || !fromAbove(n)) continue; // the top and front, away from the side corners
    offsets.push(uv.getX(i) * tile - x); // where the pattern starts is the anchor's business; it must be the same everywhere
  }
  const checked = offsets.length;
  const mid = offsets.slice().sort((p, q) => p - q)[checked >> 1];
  const worst = Math.max(...offsets.map((o) => Math.abs(o - mid)));
  assert.ok(checked > 100);
  assert.ok(worst < 0.006, `the stripe position stays within 6 mm (${(worst * 1000).toFixed(1)} mm)`);
});

test("the fabric is barely stretched on the visible cushion, and mirrored nowhere but the corner pleats", () => {
  const g = cushion();
  const out = upholsteryProject(g, all(g), one, 0.1);
  const d = uvDistortion(out, all(out), one, (_t, n) => n[1] > -0.3);
  // A flat sheet cannot cover a box corner without folding (real upholstery pleats there): the four rounded vertical
  // corners may fold, nothing else may.
  assert.ok(d.flipped < 0.05, `folded share ${d.flipped.toFixed(3)}`);
  // Away from the corners: more than the rounding (3.5 cm) plus 7.5 cm from a vertical corner edge (the pleat tapers
  // out along the lower border).
  const nearCorner = (c: [number, number, number]) => Math.abs(c[0] - 0.3) > 0.25 - 0.11 && Math.abs(c[2] + 0.1) > 0.225 - 0.11;
  const away = uvDistortion(out, all(out), one, (_t, n, c) => n[1] > -0.3 && !nearCorner(c));
  assert.equal(away.flipped, 0, "top, front, back and sides are never mirrored");
  assert.ok(d.stretch < 1.25, `stretch ${d.stretch.toFixed(2)}`);
  const box = boxProject(g, all(g), one, 0.1, 0.1);
  const db = uvDistortion(box, all(box), one, (_t, n) => n[1] > -0.3);
  assert.ok(d.stretch <= db.stretch + 1e-6, `upholstery ${d.stretch.toFixed(2)} vs box ${db.stretch.toFixed(2)}`);
});

test("the physical size holds: a 10 cm tile is 10 cm of the cushion's top", () => {
  const g = cushion();
  const out = upholsteryProject(g, all(g), one, 0.1);
  const uv = out.getAttribute("uv"), pos = out.getAttribute("position"), nrm = out.getAttribute("normal");
  let lo = Infinity, hi = -Infinity, xlo = Infinity, xhi = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (nrm.getY(i) < 0.99) continue; // the flat top
    lo = Math.min(lo, uv.getX(i));
    hi = Math.max(hi, uv.getX(i));
    xlo = Math.min(xlo, pos.getX(i));
    xhi = Math.max(xhi, pos.getX(i));
  }
  assert.ok(Math.abs((hi - lo) * 0.1 - (xhi - xlo)) < 0.006, `${((hi - lo) * 0.1).toFixed(4)} m of pattern over ${(xhi - xlo).toFixed(4)} m`); // within 1.5%
});

test("the projection is chosen from the part and its material: fabric sheet, boards, round post, own UVs", () => {
  const seat = cushion();
  assert.ok(curvedShare(seat, all(seat), one) > 0.08);
  assert.equal(autoProjection(seat, all(seat), one, { wood: false, uvValid: false, uploaded: true }), "upholstery");
  const box = new BoxGeometry(0.5, 0.06, 0.45); // a sharp-edged box seat: per side, the box projection unfolds it
  assert.equal(autoProjection(box, all(box), one, { wood: false, uvValid: false, uploaded: true }), "box");
  const board = new BoxGeometry(0.6, 0.02, 0.4);
  assert.equal(autoProjection(board, all(board), one, { wood: true, uvValid: false, uploaded: false }), "box");
  assert.equal(autoProjection(board, all(board), one, { wood: false, uvValid: true, uploaded: false }), "uv");
  const post = new CylinderGeometry(0.03, 0.03, 0.45, 32, 4, true);
  assert.ok(cylinderAxis(post, all(post), one));
  assert.equal(autoProjection(post, all(post), one, { wood: false, uvValid: false, uploaded: true }), "cylinder");
  assert.equal(autoProjection(seat, all(seat), one, { wood: true, uvValid: false, uploaded: false }), "box");
  // A padded panel standing up (a headboard): the same draped sheet, planar on its front.
  const panel = cushion(0.5, 0.08, 0.45).rotateX(Math.PI / 2); // a padded seat back
  assert.equal(autoProjection(panel, all(panel), one, { wood: false, uvValid: false, uploaded: true }), "upholstery");
});

test("around a round part the fabric wraps with one seam, at its true circumference", () => {
  const post = new CylinderGeometry(0.05, 0.05, 0.4, 48, 4, true);
  const round = cylinderAxis(post, all(post), one)!;
  const out = cylinderProject(post, all(post), one, 0.1, round);
  const d = uvDistortion(out, all(out), one);
  assert.equal(d.flipped, 0);
  assert.ok(d.stretch < 1.1, `stretch ${d.stretch.toFixed(2)}`);
  const uv = out.getAttribute("uv");
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    lo = Math.min(lo, uv.getX(i));
    hi = Math.max(hi, uv.getX(i));
  }
  assert.ok(Math.abs((hi - lo) * 0.1 - 2 * Math.PI * 0.05) < 0.01, "u spans the circumference, no squeezed band");
});

test("the same part laid out twice gives the same coordinates (save, reload and export agree)", () => {
  const g = cushion();
  const a = upholsteryProject(g, all(g), one, 0.1).getAttribute("uv").array;
  const b = upholsteryProject(g, all(g), one, 0.1).getAttribute("uv").array;
  assert.deepEqual(Array.from(a), Array.from(b));
});

test("a coarse rounded cushion (few, big triangles) still wraps its borders as one sheet", () => {
  // Six segments a side: big triangles across the centre lines, where the distance has its crease.
  const g = cushion(0.5, 0.08, 0.45, 0.035, 6);
  const out = upholsteryProject(g, all(g), one, 0.1);
  assert.ok(visibleSeam(out, fromAbove) < 1e-5, "continuous over the borders");
  const top = uvDistortion(out, all(out), one, (_t, n) => n[1] > 0.5);
  assert.ok(top.flipped < 1e-6, "the top is never folded");
  assert.ok(top.stretch < 1.15, `top stretch ${top.stretch.toFixed(3)}`);
});

test("a bumpy, domed generated seat keeps straight, evenly spaced stripes across its top", () => {
  // Random bumps (up to 4 mm) and a dome, as a generated mesh has: the seating surface must stay planar in the pattern.
  const g = cushion();
  const pos = g.getAttribute("position");
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - 0.3, z = pos.getZ(i) + 0.1;
    const dome = 0.015 * Math.max(0, 1 - (x * x) / 0.06 - (z * z) / 0.05);
    pos.setXYZ(i, pos.getX(i) + rand() * 0.004, pos.getY(i) + rand() * 0.004 + (pos.getY(i) > 0.45 ? dome : 0), pos.getZ(i) + rand() * 0.004);
  }
  g.computeVertexNormals();
  const out = upholsteryProject(g, all(g), one, 0.1);
  const p = out.getAttribute("position"), uv = out.getAttribute("uv"), nrm = out.getAttribute("normal");
  const off: number[] = [];
  for (let i = 0; i < p.count; i++) {
    if (nrm.getY(i) < 0.97) continue; // the seating surface
    off.push(uv.getX(i) * 0.1 - p.getX(i));
  }
  const spread = Math.max(...off) - Math.min(...off);
  assert.ok(off.length > 100 && spread < 0.0005, `stripes stay straight across the top (${(spread * 1000).toFixed(2)} mm)`);
});
