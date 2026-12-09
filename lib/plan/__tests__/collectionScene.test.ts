import assert from "node:assert/strict";
import { test } from "node:test";
import { centred, footprint, uncentred, type SceneItem } from "../../collections/scene";

const piece = (instanceId: string, x: number, z: number, rotation_y = 0, w = 2, d = 1): SceneItem => ({ instanceId, modelId: "m", glbUrl: "/m.glb", width_m: w, height_m: 0.8, depth_m: d, x, z, rotation_y });

test("the footprint covers every piece as it is turned", () => {
  const f = footprint([piece("sofa", 2, 1), piece("table", 2, 3, 90, 1.2, 0.6)])!;
  assert.deepEqual([f.minX, f.maxX], [1, 3]); // the sofa's 2 m across
  assert.ok(Math.abs(f.maxZ - 3.6) < 1e-9); // the turned table reaches 0.6 m past its centre
  assert.ok(Math.abs(f.minZ - 0.5) < 1e-9);
});

test("AR gets each piece around the room's centre, and saving back keeps the room where it was", () => {
  const items = [piece("sofa", 2, 1), piece("pouf-1", 1, 2.5, 30, 0.5, 0.5), piece("pouf-2", 3, 2.5, 0, 0.5, 0.5)];
  const local = centred(items);
  // Distances between pieces are unchanged.
  assert.ok(Math.abs((local["pouf-2"][0] - local["pouf-1"][0]) - 2) < 1e-9);
  assert.deepEqual(uncentred(items, local), items.map((it) => ({ ...it, y: 0 })));
  // One pouf moved 0.5 m in AR: only it changes, in room coordinates.
  const moved = uncentred(items, { ...local, "pouf-1": [local["pouf-1"][0] + 0.5, 0, local["pouf-1"][2], 390] });
  assert.equal(moved[1].x, 1.5);
  assert.equal(moved[1].rotation_y, 30);
  assert.equal(moved[0].x, 2);
});
