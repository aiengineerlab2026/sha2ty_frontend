import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Box3, Group, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildGeometry, componentDef, fit, gapFill, interference, refit, specBox, type AddedSpec, type Probe } from "../parts3d";
import { schedule, stateDims, type Box, type PartInput, type V3 } from "../../designs/workOrder";

const box = (min: V3, max: V3) => new Box3(new Vector3(...min), new Vector3(...max));
const ONE = new Vector3(1, 1, 1); // metres per model unit
const nothing: Probe = () => null;

test("a custom piece is a free, fully resizable solid", () => {
  const def = componentDef("custom_piece")!;
  assert.equal(def.placement, "free");
  assert.deepEqual(def.resizable, [true, true, true]);
  assert.equal(def.nameAr, "قطعة مخصصة");
  const g = buildGeometry({ type: "custom_piece", size: [0.42, 0.012, 0.018] }, ONE);
  g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new Vector3());
  assert.ok(Math.abs(s.x - 0.42) < 1e-6 && Math.abs(s.y - 0.012) < 1e-6 && Math.abs(s.z - 0.018) < 1e-6, "exactly its own width, height and depth (float32)");
  assert.ok(g.getAttribute("normal") && g.getAttribute("uv") && g.index, "normals, UVs and a closed indexed box");
  assert.equal(g.index!.count, 36);
});

test("placed by hand against a surface: its thin side along that surface's normal", () => {
  const def = componentDef("custom_piece")!;
  const onDoor = fit(def, { point: new Vector3(0, 1, 0.3), normal: new Vector3(0, 0, 1), partId: "door" }, nothing, { front: () => null, sweeps: [] }, ONE);
  assert.ok(onDoor.valid);
  assert.equal(Math.min(...onDoor.size), onDoor.size[2], "a strip lying on the door's face");
  assert.ok(Math.abs(onDoor.center[2] - (0.3 + onDoor.size[2] / 2)) < 1e-9, "against the face, not through it");
  const onShelf = fit(def, { point: new Vector3(0, 0.9, 0), normal: new Vector3(0, 1, 0), partId: "shelf" }, nothing, { front: () => null, sweeps: [] }, ONE);
  assert.equal(Math.min(...onShelf.size), onShelf.size[1], "on a shelf: thin side up");
});

// The gaps of the wardrobe in the report: upper and lower doors one above the other, two doors side by side,
// two drawer fronts.
const upper = box([-0.88, 1.36, 0.282], [-0.46, 2.47, 0.3]);
const lower = box([-0.88, 0.2, 0.282], [-0.46, 1.34, 0.3]);
const next = box([-0.455, 0.2, 0.282], [-0.0, 2.47, 0.3]);
const drawer1 = box([0.02, 0.36, 0.282], [0.88, 0.59, 0.3]);
const drawer2 = box([0.02, 0.1, 0.282], [0.88, 0.352, 0.3]);

test("fill gap: a horizontal filler between an upper and a lower door", () => {
  const f = gapFill(upper, lower);
  assert.ok(f.valid);
  assert.equal(f.axis, 1, "across the gap: up and down");
  assert.ok(Math.abs(f.size[1] - 0.02) < 1e-9, "the 2 cm gap");
  assert.ok(Math.abs(f.size[0] - 0.42) < 1e-9 && Math.abs(f.size[2] - 0.018) < 1e-9, "the doors' shared width and their thickness");
  assert.ok(Math.abs(f.center[1] - 1.35) < 1e-9);
});

test("fill gap: a vertical filler between two doors side by side, and one between drawer fronts", () => {
  const v = gapFill(lower, next);
  assert.equal(v.axis, 0);
  assert.ok(Math.abs(v.size[0] - 0.005) < 1e-9 && Math.abs(v.size[1] - 1.14) < 1e-9, "the 5 mm seam over their shared height");
  const d = gapFill(drawer1, drawer2);
  assert.equal(d.axis, 1);
  assert.ok(Math.abs(d.size[1] - 0.008) < 1e-9 && Math.abs(d.size[0] - 0.86) < 1e-9);
});

test("fill gap: clearance, and parts that do not face each other, are handled honestly", () => {
  const c = gapFill(upper, lower, 0.002);
  assert.ok(Math.abs(c.size[1] - 0.016) < 1e-9, "2 mm kept at each side");
  assert.ok(!gapFill(upper, lower, 0.011).valid, "a clearance wider than the gap");
  assert.ok(!gapFill(upper, drawer1).valid, "diagonal parts: no rectangular gap is pretended");
  assert.ok(!gapFill(lower, box([-0.46, 0.2, 0.282], [0, 1.34, 0.3])).valid, "touching parts: no gap");
});

test("what a piece may run into is a warning, never a block; its own host does not count", () => {
  const piece = specBox({ size: [0.42, 0.02, 0.018], center: [-0.67, 1.35, 0.291] });
  const solid: Probe = () => ({ distance: 0, partId: "side_left" });
  assert.deepEqual(interference(piece, solid, [], null).map((w) => w.kind), ["overlap"]);
  const sweeps = [{ label: "Upper left door", boxes: [box([-0.9, 1.3, 0.28], [-0.4, 2.5, 0.8])], component: "door_upper_left" }];
  assert.deepEqual(interference(piece, nothing, sweeps, null), [{ kind: "path", part: "Upper left door" }]);
  assert.deepEqual(interference(piece, nothing, sweeps, "door_upper_left"), [], "attached to that door: it moves with it");
});

test("an auto-fitting filler follows the parts it was fitted between; a fixed one keeps its size", () => {
  const shelfA: AddedSpec = { id: "a", type: "shelf", size: [0.5, 0.018, 0.4], center: [0, 1, 0] };
  const shelfB: AddedSpec = { id: "b", type: "shelf", size: [0.5, 0.018, 0.4], center: [0, 1.3, 0] };
  const fill = gapFill(specBox(shelfA), specBox(shelfB));
  const piece: AddedSpec = { id: "p", type: "custom_piece", size: fill.size, center: fill.center, gap: { a: "a", b: "b", axis: 1, clearance: 0, autofit: true } };
  const moved = { ...shelfB, center: [0, 1.5, 0] as [number, number, number] };
  const specs = [shelfA, moved, piece];
  const [, , after] = refit(specs, (id) => { const s = specs.find((x) => x.id === id); return s ? specBox(s) : null; });
  assert.ok(Math.abs(after.size[1] - (0.5 - 0.018)) < 1e-9, "the filler grew to the new gap");
  const fixed = { ...piece, gap: { ...piece.gap!, autofit: false } };
  assert.deepEqual(refit([shelfA, moved, fixed], (id) => specBox([shelfA, moved].find((x) => x.id === id)!))[2], fixed);
});

test("saved and reloaded, a custom piece is the same piece (its spec is plain data)", () => {
  const piece: AddedSpec = { id: "added_custom_piece_x", type: "custom_piece", size: [0.42, 0.02, 0.018], center: [-0.67, 1.35, 0.291], parent: "door_upper_left",
    name: "حشوة أفقية", hidden: false, gap: { a: "door_upper_left", b: "door_lower_left", axis: 1, clearance: 0, autofit: true } };
  assert.deepEqual(JSON.parse(JSON.stringify(piece)), piece);
});

test("on the real wardrobe (43a5b0c2): the gap between its upper and lower left doors is found and filled", async () => {
  const data = readFileSync("lib/plan/__tests__/dividerWardrobe.glb");
  const scene = await new Promise<Group>((resolve, reject) => new GLTFLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), "", (g) => resolve(g.scene), reject));
  scene.updateMatrixWorld(true);
  const boxOf = (id: string) => {
    const b = new Box3();
    scene.traverse((o) => { const m = o as Mesh; if (m.isMesh && (m.userData.partId ?? m.parent?.userData.partId) === id) b.union(new Box3().setFromObject(m)); });
    return b;
  };
  const f = gapFill(boxOf("door_upper_left"), boxOf("door_lower_left"));
  assert.ok(f.valid, f.reason);
  assert.equal(f.axis, 1);
  assert.ok(f.size[1] > 0.001 && f.size[1] < 0.05, `a thin horizontal filler (${(f.size[1] * 100).toFixed(1)} cm)`);
});

// ---- the work order: a custom piece is a real component with its own sizes ----

const part = (id: string, name: string, b: Box, extra: Partial<PartInput> = {}): PartInput => ({
  id, name, nameAr: name, box: b, size: [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]], quantity: 1, pieces: null, moving: null, added: false, decorative: false, soft: false, fitting: false, material: null, carried: false, ...extra,
});

test("in the report: a filler panel is a board, a strip or block is its own W × H × D, all drawn with their sizes", () => {
  const filler = part("added_custom_piece_a", "Horizontal filler", { min: [-0.88, 1.3, 0.282], max: [-0.46, 1.4, 0.3] }, { added: true, addedType: "custom_piece" });
  const strip = part("added_custom_piece_s", "Filler strip", { min: [-0.88, 1.34, 0.282], max: [-0.46, 1.36, 0.3] }, { added: true, addedType: "custom_piece" });
  const s = schedule([strip])[0];
  assert.equal(s.kind, "assembly");
  assert.deepEqual(s.dims, { width: 42, height: 2, depth: 1.8 });
  assert.ok(!s.envelope, "a 2 cm strip is not a sheet: its own exact sizes");
  const block = part("added_custom_piece_b", "Support block", { min: [0, 0, 0], max: [0.1, 0.12, 0.1] }, { added: true, addedType: "custom_piece" });
  const rows = schedule([filler, block]);
  const f = rows.find((r) => r.ids.includes(filler.id))!;
  assert.equal(f.kind, "board");
  assert.deepEqual(f.dims, { length: 42, width: 10, thickness: 18 });
  assert.equal(f.name, "Horizontal filler");
  const b = rows.find((r) => r.ids.includes(block.id))!;
  assert.equal(b.kind, "assembly");
  assert.ok(!b.envelope, "a solid piece's own size, not an assembly envelope");
  const whole = { min: [-0.9, 0, 0] as V3, max: [0.9, 2.5, 0.3] as V3 };
  const corners = (x: Box): V3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? x.max[0] : x.min[0], i & 2 ? x.max[1] : x.min[1], i & 4 ? x.max[2] : x.min[2]]);
  const dims = stateDims("closed", [filler, block], rows, whole, (id) => corners([filler, block].find((p) => p.id === id)!.box), () => [0, 1, 2]);
  assert.equal(f.dims.length, 42);
  assert.ok(dims.some((d) => d.marker && d.ref === f.ref), "numbered on the closed view; its cutting size is on its own drawing");
  assert.ok(!dims.some((d) => d.id.startsWith(filler.id) && d.label === "width"));
});

// ---- the whole library ----

test("every supported part is in the library, recommended first and searchable in Arabic and English", async () => {
  const { REGISTRY, matches, suggested } = await import("../parts3d");
  const types = REGISTRY.map((d) => d.type);
  for (const t of ["top_panel", "bottom_panel", "side_panel", "back", "shelf", "divider", "door", "drawer", "rod", "handle", "leg", "support", "strip", "custom_piece"]) assert.ok(types.includes(t), t);
  const find = (q: string) => REGISTRY.filter((d) => matches(d, q)).map((d) => d.type);
  assert.ok(find("لوح علوي").includes("top_panel"));
  assert.ok(find("ماسورة").includes("rod"), "Egyptian words find their part");
  assert.ok(find("ضلفة").includes("door"));
  assert.ok(find("دعامه").includes("support"), "ta marbuta / ha alike");
  assert.ok(find("trim").includes("strip") && find("Hanging").includes("rod"));
  const chair = suggested("dining chair");
  assert.ok(chair.fits.some((d) => d.type === "leg") && chair.fits.length + chair.more.length === REGISTRY.length, "all parts offered, the chair's first");
});

test("top, bottom and side panels fit the compartment they are dropped in", async () => {
  const { componentDef } = await import("../parts3d");
  // a 1 m wide, 2 m high, 0.5 m deep compartment (rays meet its walls), open at the front
  const room = { min: new Vector3(-0.5, 0, -0.25), max: new Vector3(0.5, 2, 0.25) };
  const probe: Probe = (o, d) => {
    const k = d.x ? 0 : d.y ? 1 : 2;
    const s = Math.sign(d.getComponent(k));
    const wall = s > 0 ? room.max.getComponent(k) : room.min.getComponent(k);
    if (k === 2 && s > 0) return null; // open front
    return { distance: Math.abs(wall - o.getComponent(k)), partId: "carcass" };
  };
  const around = { front: () => ({ z: 0.25, part: null }), sweeps: [] };
  const hit = (x: number, y: number) => ({ point: new Vector3(x, y, -0.25), normal: new Vector3(0, 0, 1), partId: "back" });
  const top = fit(componentDef("top_panel")!, hit(0, 1), probe, around, ONE);
  assert.ok(top.valid && Math.abs(top.center[1] - (2 - 0.009)) < 1e-6 && top.size[0] > 0.99, "across the top, its full width");
  const bottom = fit(componentDef("bottom_panel")!, hit(0, 1), probe, around, ONE);
  assert.ok(bottom.valid && Math.abs(bottom.center[1] - 0.009) < 1e-6);
  const side = fit(componentDef("side_panel")!, hit(0.3, 1), probe, around, ONE);
  assert.ok(side.valid && Math.abs(side.center[0] - (0.5 - 0.009)) < 1e-6 && Math.abs(side.size[1] - 2) < 1e-6, "up the nearer side, its full height");
  const strip = fit(componentDef("strip")!, { point: new Vector3(0, 1, 0.3), normal: new Vector3(0, 0, 1), partId: "door" }, nothing, around, ONE);
  assert.ok(strip.valid && Math.min(...strip.size) === strip.size[2], "a strip lies on the face it is put on");
});

test("a drawer built as a box reports its box size; a front alone reports none", async () => {
  const { constructionSpecs } = await import("../../designs/workOrder");
  const box3 = (min: V3, max: V3): Box => ({ min, max });
  const drawer = part("added_drawer_1", "Drawer", box3([-0.3, 0.1, -0.2], [0.3, 0.28, 0.25]), { moving: "translation", added: true, addedType: "drawer" });
  const front = part("front", "Drawer front", box3([-0.3, 0.3, 0.232], [0.3, 0.5, 0.25]), { moving: "translation" });
  const rows = schedule([drawer, front]);
  const specs = constructionSpecs([drawer, front], [{ component: drawer.id, type: "translation", axis: "z" }, { component: front.id, type: "translation", axis: "z" }], rows, box3([-0.5, 0, -0.25], [0.5, 1, 0.25]), null, null, []);
  const boxes = specs.filter((x) => x.key === "drawer_box");
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].value, "60 × 45 × 18", "width × depth × height, cm");
});
