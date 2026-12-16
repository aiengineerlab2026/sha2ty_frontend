import test from "node:test";
import assert from "node:assert/strict";
import { separateScreenLabels } from "../labelOverlap";

test("labels far apart stay put", () => {
  const out = separateScreenLabels([
    { x: 0, y: 0, dist: 1 },
    { x: 400, y: 0, dist: 1.1 },
  ]);
  assert.deepEqual(out.map((o) => o.hide), [false, false]);
  assert.equal(out[0].dx, 0);
  assert.equal(out[0].dy, 0);
});

test("the farther of two stacked labels is pushed, then hidden if it still covers", () => {
  const out = separateScreenLabels([
    { x: 100, y: 100, dist: 1 },
    { x: 100, y: 100, dist: 3 },
  ]);
  assert.equal(out[0].hide, false);
  assert.ok(out[1].hide || Math.hypot(out[1].dx, out[1].dy) > 20);
});

test("a closer label keeps its place when two overlap", () => {
  const out = separateScreenLabels([
    { x: 50, y: 50, dist: 2 },
    { x: 55, y: 52, dist: 8 },
  ]);
  assert.equal(out[0].hide, false);
  assert.equal(out[0].dx, 0);
  assert.equal(out[0].dy, 0);
  assert.ok(out[1].hide || Math.hypot(out[1].dx, out[1].dy) > Math.hypot(out[0].dx, out[0].dy));
});
