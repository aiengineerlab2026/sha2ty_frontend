/** Walking through a plan (components/plan/WalkControls): where the walker may stand. Pure. */

/** Inside a room's floor, or within a body's width of its edge (a doorway between two rooms sits on their edges). */
export function onFloor(x: number, z: number, floors: [number, number][][]) {
  for (const poly of floors) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i];
      const [xj, zj] = poly[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return true;
    // Near its edge: a doorway crosses the wall's thickness between two rooms' outlines.
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, az] = poly[j];
      const [bx, bz] = poly[i];
      const ex = bx - ax, ez = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      if (Math.hypot(x - (ax + t * ex), z - (az + t * ez)) < EDGE) return true;
    }
  }
  return false;
}

/** How far past a room's outline a doorway may lead (the thickest walls, and a little). */
const EDGE = 0.35;
