import assert from "node:assert/strict";
import { test } from "node:test";
import { tilted } from "../placementValidation";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("tilting about X gives exactly what it gave before (saved plans do not move)", () => {
  const size = { width: 2, height: 0.8, depth: 1 };
  for (const deg of [-90, -30, 0, 15, 45, 90]) {
    const t = (deg * Math.PI) / 180;
    const c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
    const got = tilted(size, deg);
    near(got.height, size.height * c + size.depth * s);
    near(got.depth, size.height * s + size.depth * c);
    near(got.shift, (size.height * Math.sin(t)) / 2);
    near(got.lift, (size.depth / 2) * s);
    near(got.width, 2);
  }
});

test("tilting about Z lifts the piece onto its lower edge and moves its footprint sideways", () => {
  const t = tilted({ width: 2, height: 0.8, depth: 1 }, 0, 90); // on its side
  near(t.height, 2);
  near(t.width, 0.8);
  near(t.depth, 1);
  near(t.lift, 1); // half its width now below the base: lifted to stand on the floor
  near(t.shiftX, -0.4);
});

test("an uploaded lamp or vase dropped over an uploaded table stands on its top; a floor lamp stays on the floor", async () => {
  const { restOnSurfaces, localWarnings } = await import("../placementValidation");
  const base = { company: "", glbUrl: "x.glb", rotation_y: 0, y: 0, warnings: [] as string[], category: "furniture" };
  const table = { ...base, instanceId: "t", modelId: "t", title: "10_rear_pedestal_side_table", width_m: 0.6, height_m: 0.55, depth_m: 0.6, x: 1, z: 1 };
  const lamp = { ...base, instanceId: "l", modelId: "l", title: "table_lamp", width_m: 0.3, height_m: 0.5, depth_m: 0.3, x: 1, z: 1 };
  const vase = { ...base, instanceId: "v", modelId: "v", title: "مزهرية", width_m: 0.15, height_m: 0.3, depth_m: 0.15, x: 1.1, z: 1 };
  const floorLamp = { ...base, instanceId: "f", modelId: "f", title: "tall_dish_floor_lamp", width_m: 0.4, height_m: 1.6, depth_m: 0.4, x: 1, z: 1 };
  const [, onTop, vaseOnTop, standing] = restOnSurfaces([table, lamp, vase, floorLamp]);
  assert.equal(onTop.y, 0.55);
  assert.equal(vaseOnTop.y, 0.55);
  assert.equal(standing.y, 0); // too tall for a table
  const room = { rooms: [{ id: "r", name: "Living", polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }], walls: [], height: 2.8 } as never;
  assert.ok(!localWarnings(onTop, room, [table, onTop]).some((w) => w.includes("intersects"))); // on it, not colliding with it
  assert.ok(localWarnings(standing, room, [table, standing]).some((w) => w.includes("intersects")));
});
