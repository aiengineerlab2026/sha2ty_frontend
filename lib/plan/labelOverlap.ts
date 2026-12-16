/** Screen-space size of a width/depth/height tag (px), including a little air. */
export const TAG = { w: 100, h: 48, pad: 10 };
const MAX_PUSH = 80;

export type ScreenLabel = { x: number; y: number; dist: number };

/** Spread overlapping tags; if they still collide, hide the one farther from the camera. */
export function separateScreenLabels(pts: ScreenLabel[], w = TAG.w, h = TAG.h, pad = TAG.pad): { dx: number; dy: number; hide: boolean }[] {
  const n = pts.length;
  const dx = new Array(n).fill(0);
  const dy = new Array(n).fill(0);
  const hide = pts.map(() => false);
  if (n < 2) return pts.map(() => ({ dx: 0, dy: 0, hide: false }));

  const clash = (i: number, j: number) => {
    const ox = w + pad - Math.abs(pts[i].x + dx[i] - (pts[j].x + dx[j]));
    const oy = h + pad - Math.abs(pts[i].y + dy[i] - (pts[j].y + dy[j]));
    return ox > 0 && oy > 0 ? { ox, oy } : null;
  };

  for (let pass = 0; pass < 8; pass++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (hide[i] || hide[j]) continue;
        const hit = clash(i, j);
        if (!hit) continue;
        const far = pts[i].dist >= pts[j].dist ? i : j;
        const near = far === i ? j : i;
        let vx = pts[far].x + dx[far] - (pts[near].x + dx[near]);
        let vy = pts[far].y + dy[far] - (pts[near].y + dy[near]);
        const len = Math.hypot(vx, vy);
        if (len < 0.5) {
          vx = 0.7;
          vy = -1;
        } else {
          vx /= len;
          vy /= len;
        }
        const push = Math.min(hit.ox, hit.oy) * 0.55 + 2;
        dx[far] += vx * push;
        dy[far] += vy * push;
        const mag = Math.hypot(dx[far], dy[far]);
        if (mag > MAX_PUSH) {
          dx[far] *= MAX_PUSH / mag;
          dy[far] *= MAX_PUSH / mag;
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (hide[i] || hide[j]) continue;
      if (!clash(i, j)) continue;
      hide[pts[i].dist >= pts[j].dist ? i : j] = true;
    }
  }
  return pts.map((_, i) => ({ dx: dx[i], dy: dy[i], hide: hide[i] }));
}
