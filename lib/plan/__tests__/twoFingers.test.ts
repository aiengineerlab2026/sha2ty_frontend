import assert from "node:assert/strict";
import { test } from "node:test";
import { moveTwoFingers, twoFingers, type Finger } from "../twoFingers";

/** Plays `frames` positions of both fingers; the sum of every step, and the largest single one. */
function play(g: ReturnType<typeof twoFingers>, at: (i: number) => [Finger, Finger], frames: number) {
  const sum = { x: 0, y: 0, turn: 0, peak: 0 };
  for (let i = 1; i <= frames; i++) {
    const s = moveTwoFingers(g, ...at(i));
    sum.x += s.x; sum.y += s.y; sum.turn += s.turn;
    sum.peak = Math.max(sum.peak, Math.hypot(s.x, s.y), Math.abs(s.turn) * 100);
  }
  return sum;
}
const around = (deg: number, cx = 300, cy = 300, r = 100): [Finger, Finger] => {
  const t = (deg * Math.PI) / 180;
  return [{ x: cx - r * Math.cos(t), y: cy - r * Math.sin(t) }, { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) }];
};

test("a two-finger drag pans and never turns, and starts without a jump", () => {
  const s = play(twoFingers(...around(0)), (i) => around(Math.sin(i) * 1.5, 300 + i * 3, 300 + i * 2), 40);
  assert.ok(s.x > 100 && s.y > 65);
  assert.equal(s.turn, 0);
  assert.ok(s.peak < 5);
});
test("a twist turns by the fingers' own angle, also past 180°, and never pans", () => {
  const s = play(twoFingers(...around(150)), (i) => around(150 + i * 2), 45);
  assert.ok(Math.abs((s.turn * 180) / Math.PI - 90) < 8);
  assert.equal(Math.hypot(s.x, s.y), 0);
});
test("one finger turning around a still one is a twist", () => {
  const still = { x: 200, y: 300 };
  const s = play(twoFingers(still, { x: 400, y: 300 }), (i) => [still, { x: 200 + 200 * Math.cos(i / 40), y: 300 + 200 * Math.sin(i / 40) }], 40);
  assert.ok(s.turn > 0.8);
  assert.equal(Math.hypot(s.x, s.y), 0);
});
test("a pinch does nothing, with both fingers or one", () => {
  for (const at of [(i: number) => around(0, 300, 300, 100 + i * 3), (i: number): [Finger, Finger] => [{ x: 200, y: 300 }, { x: 400 + i * 4, y: 300 }]]) {
    const s = play(twoFingers(...around(0)), at, 40);
    assert.deepEqual([s.x, s.y, s.turn], [0, 0, 0]);
  }
});
test("resting fingers that tremble move nothing", () => {
  const s = play(twoFingers(...around(0)), (i) => around(Math.sin(i * 2), 300 + Math.cos(i) * 2, 300), 100);
  assert.deepEqual([s.x, s.y, s.turn], [0, 0, 0]);
});
test("a drag that becomes a twist changes over without lifting", () => {
  const g = twoFingers(...around(0));
  play(g, (i) => around(0, 300 + i * 3), 30);
  const s = play(g, (i) => around(i * 2, 390), 40);
  assert.equal(g.kind, "twist");
  assert.ok(s.turn > 0.8);
});
