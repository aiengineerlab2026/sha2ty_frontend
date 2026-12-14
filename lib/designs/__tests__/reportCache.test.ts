import { test } from "node:test";
import assert from "node:assert/strict";
import { mapLimit, viewsKey } from "../reportCache";
import type { ItemDesign } from "../schema";

test("mapLimit keeps order and never runs more than the limit at once", async () => {
  let running = 0, most = 0;
  const out = await mapLimit([30, 5, 20, 1, 10], 2, async (ms, i) => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, ms));
    running--;
    return i;
  });
  assert.deepEqual(out, [0, 1, 2, 3, 4]);
  assert.equal(most, 2);
});

test("a piece's drawings are the same only while its model, size and materials are", async () => {
  const item: ItemDesign = { source: { model_id: "m", title: "Sofa", glb_url: "https://files/s.glb" }, dimensions: { width: 2, height: 0.9, depth: 0.9 }, material_edits: {} } as ItemDesign;
  const same = await viewsKey(structuredClone(item), "sofa");
  assert.equal(await viewsKey(item, "sofa"), same);
  assert.notEqual(await viewsKey({ ...item, dimensions: { width: 2.2, height: 0.9, depth: 0.9 } }, "sofa"), same);
  assert.notEqual(await viewsKey({ ...item, material_edits: { seat: { color: "#000000" } } } as ItemDesign, "sofa"), same);
  assert.notEqual(await viewsKey({ ...item, removed_parts: ["arm"] }, "sofa"), same);
});
