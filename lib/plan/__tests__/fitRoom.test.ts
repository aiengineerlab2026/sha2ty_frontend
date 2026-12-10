import assert from "node:assert/strict";
import { test } from "node:test";
import { extractRoom, fitArrangement, interiorCentre, linkedSize, offsetPolygon, outsideCount, roomSummary } from "../fitRoom";
import { blocksDoor, localWarnings } from "../placementValidation";
import type { PlacedItem, PlacedRug, PlanGeometry, Vec2 } from "../types";

const item = (id: string, x: number, z: number, w = 2, d = 0.9, rotation_y = 0): PlacedItem =>
  ({ instanceId: id, modelId: "m", title: id, glbUrl: "", width_m: w, height_m: 0.8, depth_m: d, x, y: 0, z, rotation_y, mount: "floor", warnings: [], materialEdits: { seat: { color: "#aa0000" } } }) as unknown as PlacedItem;
const rug = (x: number, z: number): PlacedRug => ({ id: "rug", carpetId: "c", name: "Rug", image_url: "", width: 2, length: 3, x, z, rotation: 0 });
const rect = (w: number, d: number, x = 0, z = 0): Vec2[] => [[x, z], [x + w, z], [x + w, z + d], [x, z + d]];

const plan = (): PlanGeometry => ({
  rooms: [
    { id: "salon", name: "Salon", polygon: rect(5, 4, 1, 1), width: 5, depth: 4, height: 2.8 },
    { id: "bed", name: "Bedroom", polygon: rect(3, 4, 6.2, 1), width: 3, depth: 4, height: 2.8 },
  ],
  walls: [], openings: [], warnings: [], scale_confidence: 0.6, source: "image", wall_thickness: 0.2, height: 2.8,
  doors: [
    { id: "d1", kind: "door", start: [2, 5.05], end: [2.9, 5.05] }, // on the salon's far side
    { id: "d2", kind: "door", start: [7, 0.95], end: [7.8, 0.95] }, // the bedroom's only
  ],
  windows: [{ id: "w1", kind: "window", start: [0.95, 2], end: [0.95, 3] }],
});

test("a room of a converted plan comes out alone, at the origin, with only its own doors and windows", () => {
  const room = extractRoom(plan(), "salon");
  assert.equal(room.name, "Salon");
  assert.deepEqual(room.polygon, rect(5, 4));
  assert.deepEqual(room.doors.map((d) => d.id), ["d1"]);
  assert.deepEqual(room.doors[0].start, [1, 4.05]);
  assert.deepEqual(room.windows.map((w) => w.id), ["w1"]);
  assert.deepEqual(pick(roomSummary(plan().rooms[0])), { width: 5, depth: 4, area: 20, source: "measured" });
  // The plan's printed sizes win over the measured outline.
  assert.deepEqual(pick(roomSummary({ ...plan().rooms[0], dimensions: { width: 5, length: 4, printed: [5.5, 4.2] } })), { width: 5.5, depth: 4.2, area: 23.1, source: "printed dimensions" });
});

test("a corrected size rescales the room and its openings, never the furniture", () => {
  const room = extractRoom(plan(), "salon", { width: 6, depth: 4 });
  assert.deepEqual(room.polygon, rect(6, 4));
  assert.deepEqual(room.doors[0].start, [1.2, 4.05]);
  assert.throws(() => extractRoom(plan(), "ghost"));
});

test("walls built on the grown outline leave the floor at its real size", () => {
  assert.deepEqual(offsetPolygon(rect(4, 3), 0.1), [[-0.1, -0.1], [4.1, -0.1], [4.1, 3.1], [-0.1, 3.1]]);
  // Either winding grows outward.
  assert.deepEqual(offsetPolygon([...rect(4, 3)].reverse(), 0.1), [[-0.1, 3.1], [4.1, 3.1], [4.1, -0.1], [-0.1, -0.1]]);
  const l: Vec2[] = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
  assert.deepEqual(offsetPolygon(l, 0.1), [[-0.1, -0.1], [4.1, -0.1], [4.1, 2.1], [2.1, 2.1], [2.1, 4.1], [-0.1, 4.1]]);
});

test("the arrangement moves as one: relative positions, turns, sizes and edits kept", () => {
  const items = [item("sofa", 10, 10), item("table", 10, 11.5, 1, 0.6), item("chair", 11.5, 11.5, 0.6, 0.6, 90)];
  const { items: out, rugs, turn } = fitArrangement(items, [rug(10, 11)], rect(5, 4));
  assert.equal(turn, 0);
  assert.equal(out.length, 3);
  assert.equal(rugs.length, 1);
  const dx = out[0].x - 10, dz = out[0].z - 10;
  for (const [i, before] of items.entries()) {
    assert.ok(Math.abs(out[i].x - before.x - dx) < 1e-6 && Math.abs(out[i].z - before.z - dz) < 1e-6);
    assert.equal(out[i].rotation_y, before.rotation_y);
    assert.equal(out[i].width_m, before.width_m);
    assert.deepEqual(out[i].materialEdits, before.materialEdits);
    assert.equal(out[i].y, 0);
  }
  assert.ok(Math.abs(rugs[0].x - 10 - dx) < 1e-6);
  assert.equal(outsideCount(out, rect(5, 4)), 0);
});

test("a long arrangement turns a quarter to fit a deep room, and what cannot fit is kept, not dropped", () => {
  const items = [item("a", 0, 0, 1.8, 0.8), item("b", 2, 0, 1.8, 0.8), item("c", 4, 0, 1.8, 0.8)];
  const { items: out, turn } = fitArrangement(items, [], rect(2.5, 7));
  assert.ok(turn === 90 || turn === 270);
  assert.equal(outsideCount(out, rect(2.5, 7)), 0);
  assert.ok(out.every((i) => i.rotation_y === turn));
  const tiny = fitArrangement(items, [], rect(2, 2));
  assert.equal(tiny.items.length, 3);
  assert.ok(outsideCount(tiny.items, rect(2, 2)) > 0);
  assert.ok(tiny.items.every((i) => i.width_m === 1.8));
});

test("an L-shaped room centres the furniture inside it", () => {
  const l: Vec2[] = [[0, 0], [6, 0], [6, 1], [1, 1], [1, 6], [0, 6]];
  const c = interiorCentre(l);
  assert.ok(c.x >= 0 && c.x <= 6 && c.z >= 0 && c.z <= 6);
  assert.ok(c.x < 1 || c.z < 1, "inside one of the arms");
});

test("a piece in front of a doorway is flagged, one clear of it is not", () => {
  const room = extractRoom(plan(), "salon");
  const geometry = { ...plan(), rooms: [{ id: "r", name: "Salon", polygon: room.polygon, width: 5, depth: 4, height: 2.8 }], doors: room.doors };
  const blocking = item("sofa", 1.5, 3.5);
  const clear = item("sofa", 3.5, 1);
  assert.ok(blocksDoor(blocking, geometry));
  assert.ok(!blocksDoor(clear, geometry));
  assert.ok(localWarnings(blocking, geometry, [blocking]).some((w) => w.includes("blocks a door")));
  assert.ok(!localWarnings(clear, geometry, [clear]).some((w) => w.includes("blocks a door")));
});

test("a traced outline loses its jitter and the wall never blocks building the room", async () => {
  const { cleanOutline, wallFor } = await import("../fitRoom");
  const traced: Vec2[] = [[0, 0], [2, 0.005], [4, 0], [4.01, 0.01], [4, 3], [0, 3], [0, 1.5]];
  assert.deepEqual(cleanOutline(traced), [[0, 0], [4.01, 0.01], [4, 3], [0, 3]]);
  assert.equal(wallFor(rect(4, 3), 0.12), 0.12);
  const notch: Vec2[] = [[0, 0], [4, 0], [4, 3], [2.1, 3], [2.1, 2.9], [2, 2.9], [2, 3], [0, 3]];
  const wall = wallFor(notch, 0.12);
  assert.ok(wall * 2 < 0.1 && wall >= 0.01);
});

const pick = (s: ReturnType<typeof roomSummary>) => ({ width: s.width, depth: s.depth, area: s.area, source: s.source });

test("a printed area sizes the room by its shape, never as a length", () => {
  // An L-shaped room drawn at 18 m² (6 × 4 minus a 3 × 2 corner), printed as 25.12 m².
  const L: [number, number][] = [[0, 0], [6, 0], [6, 2], [3, 2], [3, 4], [0, 4]];
  const s = roomSummary({ name: "Living", polygon: L, dimensions: { width: 6, length: 4, printed_area: 25.12 } });
  assert.equal(s.source, "printed area");
  assert.equal(s.area, 25.12);
  assert.ok(Math.abs(s.width / s.depth - 1.5) < 0.01); // proportions kept
  assert.ok(Math.abs(s.width * s.depth * s.fill - 25.12) < 0.05); // area from the outline, not width × length
});

test("correcting width, length or area keeps the others in step", () => {
  const room = { width: 4, depth: 2 };
  assert.deepEqual(linkedSize(room, 1, "width", 6), { width: 6, depth: 3, area: 18 });
  assert.deepEqual(linkedSize(room, 1, "width", 6, false), { width: 6, depth: 2, area: 12 });
  assert.deepEqual(linkedSize(room, 0.75, "area", 24), { width: 8, depth: 4, area: 24 });
  assert.deepEqual(linkedSize(room, 1, "depth", 3), { width: 6, depth: 3, area: 18 });
});
