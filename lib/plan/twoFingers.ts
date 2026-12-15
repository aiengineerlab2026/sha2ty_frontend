/** What two fingers on a tablet's 3D view are doing: moving together (pan), turning around each other (twist) or
 * spreading (pinch, which does nothing there). Fed once a frame with both fingers; one kind acts at a time, so panning
 * and turning never fight, and it changes only when another kind clearly takes over. */

export type Finger = { x: number; y: number };
export type TwoFingers = { kind: "pan" | "twist" | "pinch" | null; a: Finger; b: Finger; x: number; y: number; arc: number; spread: number };
/** The camera's share of this frame: px to pan by, radians to turn by (clockwise on the screen is positive). */
export type Step = { x: number; y: number; turn: number };

/** Nothing moves until the fingers have travelled this far (px): resting fingers are never quite still. */
export const SLOP = 8;

export const twoFingers = (a: Finger, b: Finger): TwoFingers => ({ kind: null, a: { ...a }, b: { ...b }, x: 0, y: 0, arc: 0, spread: 0 });

export function moveTwoFingers(g: TwoFingers, a: Finger, b: Finger): Step {
  const before = { x: g.b.x - g.a.x, y: g.b.y - g.a.y }, now = { x: b.x - a.x, y: b.y - a.y };
  const size = Math.hypot(now.x, now.y);
  const x = (a.x + b.x - g.a.x - g.b.x) / 2, y = (a.y + b.y - g.a.y - g.b.y) / 2;
  const turn = Math.atan2(before.x * now.y - before.y * now.x, before.x * now.x + before.y * now.y); // never wraps at ±180°
  // Each kind's travel in px, so they compare. Once a kind is chosen older travel fades: a change of mind is seen.
  const keep = g.kind ? 0.9 : 1;
  g.x = g.x * keep + x;
  g.y = g.y * keep + y;
  g.arc = g.arc * keep + (turn * size) / 2;
  g.spread = g.spread * keep + (size - Math.hypot(before.x, before.y)) / 2;
  g.a = { ...a };
  g.b = { ...b };
  const travel = { pan: Math.hypot(g.x, g.y), twist: Math.abs(g.arc), pinch: Math.abs(g.spread) };
  const most = Math.max(travel.pan, travel.twist, travel.pinch);
  if (most > SLOP) {
    // One finger turning around a still one moves the middle as far as it turns: that is a twist (or a pinch), not a pan.
    if (!g.kind) g.kind = travel.twist >= 0.6 * most ? "twist" : travel.pinch >= 0.6 * most ? "pinch" : "pan";
    else for (const kind of ["pan", "twist", "pinch"] as const) {
      if (travel[kind] === most && Object.entries(travel).every(([k, v]) => k === kind || most > 2 * v)) g.kind = kind;
    }
  }
  return { x: g.kind === "pan" ? x : 0, y: g.kind === "pan" ? y : 0, turn: g.kind === "twist" ? turn : 0 };
}
