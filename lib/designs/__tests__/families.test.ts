import assert from "node:assert/strict";
import { test } from "node:test";
import { capturePlan, connectedPieces, constructionSpecs, cutRows, familyOf, familySpecs, roleOf, rowLabel, schedule, stateDims, type Box, type Family, type PartInput, type V3 } from "../workOrder";

const box = (min: V3, max: V3): Box => ({ min, max });
const sz = (b: Box): V3 => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
const part = (id: string, name: string, b: Box, extra: Partial<PartInput> = {}): PartInput => ({
  id, name, nameAr: name, box: b, size: sz(b), quantity: 1, pieces: null, moving: null, added: false, decorative: false, soft: false, fitting: false, material: null, carried: false, ...extra,
});
const corners = (b: Box): V3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
const union = (ps: PartInput[]): Box => ({ min: [0, 1, 2].map((k) => Math.min(...ps.map((p) => p.box.min[k]))) as V3, max: [0, 1, 2].map((k) => Math.max(...ps.map((p) => p.box.max[k]))) as V3 });
const isFittingName = (n: string) => /\b(handles?|knobs?|pulls?|rings?|foot|feet)\b/i.test(n.replace(/[_\-.]+/g, " "));
/** The capture's own step: each part gets its role in the piece's family. */
const withRoles = (parts: PartInput[], family: Family) => parts.map((p) => ({ ...p, role: roleOf(p, family) }));

function soup(boxes: Box[]): { pos: Float32Array; idx: Uint32Array } {
  const pos: number[] = [], idx: number[] = [];
  const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  for (const b of boxes) {
    const base = pos.length / 3;
    for (const c of corners(b)) pos.push(...c);
    for (const [a, p, q, r] of quads) idx.push(base + a, base + p, base + q, base + a, base + q, base + r);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

/** The Classic Salon's two-seater (request regression): a carved wooden base, two seat cushions, a back, two arms,
 * gold ornaments named like hardware ("knob", "ring"), tufting buttons and four turned legs in one mesh. */
function salonSofa(seats = 2): PartInput[] {
  const w = 0.75 * seats + 0.3;
  const legBoxes = [[0.03, 0.03], [w - 0.08, 0.03], [0.03, 0.78], [w - 0.08, 0.78]].map(([x, z]) => box([x, 0, z], [x + 0.05, 0.14, z + 0.05]));
  const legs = soup(legBoxes);
  const cushions = Array.from({ length: seats }, (_, i) => part(`seat_cushion_${i + 1}`, `Seat_Cushion_${i + 1}`, box([0.15 + 0.75 * i, 0.32, 0.1], [0.15 + 0.75 * (i + 1), 0.45, 0.72]), { material: "fabric", cls: "upholstery" }));
  const parts = [
    part("seat_frame", "Seat_Frame", box([0, 0.14, 0], [w, 0.32, 0.85]), { cls: "structural" }),
    ...cushions,
    part("back", "Sofa_Back", box([0.1, 0.32, 0.72], [w - 0.1, 0.95, 0.85]), { cls: "upholstery" }),
    part("arm_l", "Left_Armrest", box([0, 0.32, 0.05], [0.15, 0.68, 0.85]), { cls: "upholstery" }),
    part("arm_r", "Right_Armrest", box([w - 0.15, 0.32, 0.05], [w, 0.68, 0.85]), { cls: "upholstery" }),
    part("orn_1", "Gold_Knob_Ornament", box([0.05, 0.6, 0.0], [0.1, 0.65, 0.03]), { fitting: isFittingName("Gold_Knob_Ornament") }),
    part("orn_2", "Gold_Knob_Ornament_2", box([w - 0.1, 0.6, 0.0], [w - 0.05, 0.65, 0.03]), { fitting: isFittingName("Gold_Knob_Ornament_2") }),
    part("ring", "Crest_Ring", box([w / 2 - 0.1, 0.88, 0.7], [w / 2 + 0.1, 1.0, 0.74]), { fitting: isFittingName("Crest_Ring") }),
    part("buttons", "Tufting_Buttons", box([0.3, 0.6, 0.71], [w - 0.3, 0.8, 0.72])),
    part("legs", "Sofa_Feet", union(legBoxes.map((b, i) => part(`l${i}`, "x", b))), { fitting: isFittingName("Sofa_Feet"), pieces: connectedPieces(legs.pos, legs.idx) }),
  ];
  return withRoles(parts, "sofa");
}

test("the furniture family comes from the catalogue first, then the model's type, its title and its part names", () => {
  assert.equal(familyOf({ category: "wardrobe", title: "Sofa" }), "storage");
  assert.equal(familyOf({ category: "table" }), "table");
  assert.equal(familyOf({ furnitureType: "sofas", title: "Wardrobe" }), "sofa");
  assert.equal(familyOf({ title: "01_classic_two_seater_sofa" }), "sofa");
  assert.equal(familyOf({ title: "Classic salon armchair" }), "chair", "an armchair of a salon is a chair, not a sofa");
  assert.equal(familyOf({ title: "Velvet ottoman" }), "ottoman");
  assert.equal(familyOf({ title: "Entrance bench" }), "ottoman");
  assert.equal(familyOf({ title: "ترابيزة قهوة" }), "table");
  assert.equal(familyOf({ title: "سرير مودرن" }), "bed");
  assert.equal(familyOf({ title: "Model 7", names: ["Door_L", "Cabinet_Side"] }), "storage");
  assert.equal(familyOf({ title: "Model 7", opens: true }), "storage");
  assert.equal(familyOf({ title: "Model 7" }), "other");
});

test("the salon sofa: no handle, shelf, door, drawer or cabinet back panel; ornaments are carvings, the arms armrests", () => {
  const parts = salonSofa();
  const role = (id: string) => parts.find((p) => p.id === id)!.role;
  assert.equal(role("orn_1"), "carving", "a gold knob ornament on a sofa is a carving, never a handle");
  assert.equal(role("ring"), "carving");
  assert.equal(role("buttons"), "upholstery", "tufting buttons belong to the upholstery");
  assert.equal(role("arm_l"), "armrest");
  assert.equal(role("back"), "backrest", "a sofa's back is its backrest, not a cabinet back panel");
  assert.equal(role("seat_frame"), "frame", "the seat frame is the base frame, never a shelf");
  assert.equal(role("legs"), "leg", "feet are legs even though the name reads as a fitting");
  const rows = schedule(parts);
  assert.ok(rows.every((r) => r.kind !== "hardware"), "no hardware row on this sofa");
  assert.ok(rows.every((r) => !["shelves", "doors", "drawers", "fittings"].includes(r.group)));
  assert.ok(rows.every((r) => r.label && r.label_ar), "every row carries a readable name in both languages");
  assert.equal(rows.find((r) => r.ids.includes("orn_1"))!.label, "Decorative carving");
  const specs = familySpecs("sofa", parts, rows, union(parts));
  const keys = specs.map((s) => s.key);
  for (const k of ["handles", "locks", "shelves", "back_panel", "edge_banding", "hinged_doors", "drawers", "compartment"]) assert.ok(!keys.includes(k as never), `${k} is not a sofa's detail`);
  for (const k of ["overall", "seat_height", "seat", "armrest", "backrest", "base_frame", "legs", "cushions", "upholstery", "foam"]) assert.ok(keys.includes(k as never), `${k} is a sofa's detail`);
  assert.equal(specs.find((s) => s.key === "seat_height")!.value, 45);
  assert.deepEqual(specs.find((s) => s.key === "armrest")!.size, { h: 68, w: 15, d: 80 });
  assert.equal(specs.find((s) => s.key === "foam")!.value, null, "foam is to be confirmed, never invented");
});

test("four identical legs in one mesh: one row, quantity four, the size of one leg (never the box of all four)", () => {
  const rows = schedule(salonSofa());
  const legs = rows.filter((r) => r.kind === "leg");
  assert.equal(legs.length, 1);
  assert.equal(legs[0].quantity, 4);
  assert.deepEqual(legs[0].dims, { length: 14, cross_a: 5, cross_b: 5 });
});

test("a three-seater groups its three identical seat cushions; a cushion of another size is its own row", () => {
  const parts = salonSofa(3);
  const odd = parts.find((p) => p.id === "seat_cushion_3")!;
  const rows = schedule(parts);
  const seats = rows.filter((r) => r.role === "cushion");
  assert.equal(seats.length, 1);
  assert.equal(seats[0].quantity, 3);
  const bigger = { ...odd, box: box([2.4, 0.32, 0.1], [3.4, 0.45, 0.72]) };
  bigger.size = sz(bigger.box);
  const mixed = schedule(parts.map((p) => (p.id === odd.id ? bigger : p))).filter((r) => r.role === "cushion");
  assert.deepEqual(mixed.map((r) => r.quantity).sort(), [1, 2]);
  const spec = familySpecs("sofa", parts, rows, union(parts)).filter((s) => s.key === "cushions");
  assert.equal(spec[0].value, 3);
  assert.equal(spec[0].size?.t, 130, "cushion thickness in mm");
});

test("parts of one size in different materials are not grouped", () => {
  const a = part("a", "Panel", box([0, 0, 0], [0.6, 0.018, 0.4]), { material: "wood", finish: "wood|#8a5a2b|" });
  const b = part("b", "Panel", box([0, 0.5, 0], [0.6, 0.518, 0.4]), { material: "paint", finish: "paint|#ffffff|" });
  assert.equal(schedule(withRoles([a, b], "storage")).length, 2);
  assert.equal(schedule(withRoles([a, { ...b, id: "c", material: "wood", finish: a.finish }], "storage"))[0].quantity, 2);
});

test("a coffee table and a side table: tabletop with its thickness, legs, aprons, and a top view", () => {
  for (const [w, d] of [[1.2, 0.6], [0.5, 0.5]]) {
    const legBoxes = [[0, 0], [w - 0.05, 0], [0, d - 0.05], [w - 0.05, d - 0.05]].map(([x, z]) => box([x, 0, z], [x + 0.05, 0.4, z + 0.05]));
    const legs = soup(legBoxes);
    const parts = withRoles([
      part("top", "Table_Top", box([0, 0.4, 0], [w, 0.43, d]), { material: "wood" }),
      part("legs", "Legs", union(legBoxes.map((b, i) => part(`l${i}`, "x", b))), { pieces: connectedPieces(legs.pos, legs.idx) }),
      part("apron", "Apron", box([0.05, 0.32, 0.02], [w - 0.05, 0.4, 0.04])),
    ], "table");
    const rows = schedule(parts);
    const specs = familySpecs("table", parts, rows, union(parts));
    assert.deepEqual(specs.find((s) => s.key === "tabletop")!.size, { w: w * 100, d: d * 100, t: 30 });
    assert.equal(specs.find((s) => s.key === "legs")!.value, 4);
    assert.ok(specs.some((s) => s.key === "apron" && s.value === 1));
    assert.ok(!specs.some((s) => s.key === "seat_height" || s.key === "handles" || s.key === "shelves"));
    assert.ok(rows.every((r) => r.group !== "shelves"), "a tabletop is never a shelf");
    const plan = capturePlan("medium", { sliding: false, tall: false, family: "table", opens: 0 });
    assert.deepEqual(plan.states.map((s) => s.key), ["main", "front", "side", "top"]);
  }
});

test("furniture that does not open never gets closed, opened or interior views, however many parts it has", () => {
  for (const family of ["sofa", "chair", "ottoman", "bed", "other"] as Family[]) {
    const plan = capturePlan("complex", { sliding: false, tall: false, family, opens: 0 });
    assert.ok(plan.states.every((s) => !["closed", "open", "interior"].includes(s.key)), family);
    assert.ok(plan.states.some((s) => s.key === "front") && plan.states.some((s) => s.key === "side"));
  }
  assert.deepEqual(capturePlan("medium", { sliding: false, tall: false, family: "chair", opens: 0 }).states.map((s) => s.key), ["main", "front", "side"]);
  assert.deepEqual(capturePlan("medium", { sliding: false, tall: false, family: "ottoman", opens: 0 }).states.map((s) => s.key), ["main", "front", "side", "top"]);
});

test("an armchair: chair family, armrests and seat height measured; an ottoman has no backrest detail", () => {
  const parts = withRoles([
    part("seat", "Seat_Cushion", box([0.1, 0.3, 0.05], [0.7, 0.44, 0.65]), { material: "fabric" }),
    part("back", "Backrest", box([0.1, 0.44, 0.6], [0.7, 0.9, 0.75])),
    part("arm_l", "Arm_L", box([0, 0.3, 0.05], [0.1, 0.62, 0.75])),
    part("arm_r", "Arm_R", box([0.7, 0.3, 0.05], [0.8, 0.62, 0.75])),
    part("base", "Base_Frame", box([0, 0, 0], [0.8, 0.3, 0.75])),
  ], "chair");
  const specs = familySpecs("chair", parts, schedule(parts), union(parts));
  assert.equal(specs.find((s) => s.key === "seat_height")!.value, 44);
  assert.equal(specs.find((s) => s.key === "armrest")!.value, 2);
  const pouf = withRoles([part("body", "Pouf_Body", box([0, 0, 0], [0.5, 0.42, 0.5]), { cls: "upholstery" })], "ottoman");
  const ok = familySpecs("ottoman", pouf, schedule(pouf), union(pouf)).map((s) => s.key);
  assert.ok(!ok.includes("backrest") && !ok.includes("armrest"));
});

test("a bed: headboard, side rails, footboard, and the clear mattress space between them", () => {
  const parts = withRoles([
    part("head", "Headboard", box([0, 0, 0], [1.7, 1.1, 0.06])),
    part("foot", "Footboard", box([0, 0, 2.06], [1.7, 0.45, 2.12])),
    part("rail_l", "Side_Rail_L", box([0, 0.15, 0.06], [0.05, 0.35, 2.06])),
    part("rail_r", "Side_Rail_R", box([1.65, 0.15, 0.06], [1.7, 0.35, 2.06])),
    part("mattress", "Mattress", box([0.05, 0.35, 0.06], [1.65, 0.55, 2.06]), { soft: true }),
  ], "bed");
  const specs = familySpecs("bed", parts, schedule(parts), union(parts));
  assert.deepEqual(specs.find((s) => s.key === "mattress")!.size, { w: 160, l: 200 });
  assert.equal(specs.find((s) => s.key === "side_rail")!.value, 2);
  assert.equal(specs.find((s) => s.key === "mattress_support")!.value, null, "a support the model does not show is to be confirmed");
});

test("a wardrobe with real doors and drawers keeps its doors, drawers, handles and opening views", () => {
  const parts = withRoles([
    part("side_l", "Left_Side", box([0, 0, 0], [0.018, 2, 0.6])),
    part("side_r", "Right_Side", box([1.182, 0, 0], [1.2, 2, 0.6])),
    part("shelf", "Shelf", box([0.018, 1.2, 0], [1.182, 1.218, 0.58])),
    part("door_l", "Door_L", box([0, 0.4, 0.6], [0.6, 2, 0.618]), { moving: "rotation" }),
    part("drawer", "Drawer", box([0.02, 0.05, 0.1], [1.18, 0.35, 0.618]), { moving: "translation" }),
    part("handle", "Door_Handle", box([0.5, 1.0, 0.618], [0.52, 1.2, 0.64]), { fitting: true, carried: true }),
  ], "storage");
  const role = (id: string) => parts.find((p) => p.id === id)!.role;
  assert.equal(role("door_l"), "door");
  assert.equal(role("drawer"), "drawer");
  assert.equal(role("shelf"), "shelf");
  assert.equal(role("handle"), "handle");
  const rows = schedule(parts);
  const specs = constructionSpecs(parts, [{ component: "door_l", type: "rotation", axis: "y", hinge: "left" }, { component: "drawer", type: "translation", axis: "z" }], rows, union(parts), 1.2, 1.0, []);
  assert.ok(specs.some((s) => s.key === "handles" && s.value === 1));
  assert.ok(specs.some((s) => s.key === "hinged_doors") && specs.some((s) => s.key === "drawers") && specs.some((s) => s.key === "shelves"));
  assert.deepEqual(capturePlan("complex", { sliding: false, tall: true, storage: true, family: "storage", opens: 2 }).states.map((s) => s.key), ["closed", "interior"]);
});

test("a hinge on a door is a hinge, never counted as a handle", () => {
  const parts = withRoles([
    part("door", "Door", box([0, 0, 0.6], [0.6, 2, 0.618]), { moving: "rotation" }),
    part("hinge", "Hinge_Top", box([0, 1.8, 0.58], [0.02, 1.86, 0.6]), { fitting: true, carried: true }),
  ], "storage");
  const rows = schedule(parts);
  assert.deepEqual(rows.filter((r) => r.kind === "hardware").map((r) => r.role), ["hinge"]);
  const specs = constructionSpecs(parts, [{ component: "door", type: "rotation", axis: "y" }], rows, union(parts), null, null, []);
  assert.ok(!specs.some((s) => s.key === "handles"));
});

test("a customised size reaches the schedule: a 30 cm longer sofa's frame is 30 cm longer", () => {
  const base = salonSofa().find((p) => p.id === "seat_frame")!;
  const longer = { ...base, box: box([0, 0.14, 0], [base.box.max[0] + 0.3, 0.32, 0.85]) };
  longer.size = sz(longer.box);
  const before = schedule([base]).find((r) => r.role === "frame")!;
  const after = schedule([longer]).find((r) => r.role === "frame")!;
  assert.equal(Math.round(((after.dims.width ?? 0) - (before.dims.width ?? 0)) * 10) / 10, 30);
});

test("the elevations carry true-length sizes; the perspective numbers each component on the component itself", () => {
  const parts = salonSofa();
  const rows = schedule(parts);
  const whole = union(parts);
  const cornersOf = (id: string) => corners(parts.find((p) => p.id === id)!.box);
  const axesOf = (): [number, number, number] => [0, 1, 2];
  const front = stateDims("front", parts, rows, whole, cornersOf, axesOf, [0, 0, 1], "sofa");
  assert.deepEqual(front.filter((d) => d.id.startsWith("overall")).map((d) => d.label).sort(), ["height", "width"]);
  assert.ok(front.some((d) => d.label === "seat_height" && d.value === 45));
  assert.ok(front.some((d) => d.id.endsWith(":leg") && d.value === 14 && d.what === "leg_height"), "one leg, its own length, named");
  const named = Object.fromEntries(front.filter((d) => d.what).map((d) => [d.what!, d] as const));
  assert.deepEqual(Object.keys(named).sort(), ["arm_height", "back_height", "leg_height", "seat_height"]);
  assert.ok(Object.values(named).every((d) => d.placement === "outside"), "every named size is set outside the piece");
  assert.equal(named.back_height.chain, "y:right");
  assert.ok(named.seat_height.edges.length === 2, "drawn on the seat's outer edge, whichever side the view shows");
  const side = stateDims("side", parts, rows, whole, cornersOf, axesOf, [1, 0, 0], "sofa");
  assert.deepEqual(side.filter((d) => d.id.startsWith("overall")).map((d) => d.label).sort(), ["depth", "height"]);
  const top = stateDims("top", parts, rows, whole, cornersOf, axesOf, [0, 1, 0], "sofa");
  assert.deepEqual(top.map((d) => d.label).sort(), ["depth", "width"]);
  const main = stateDims("main", parts, rows, whole, cornersOf, axesOf, [0.82, 0.62, 1.2], "sofa");
  const refs = new Set(cutRows(rows).map((r) => r.ref));
  assert.ok(main.every((d) => d.marker && refs.has(d.ref!)), "only component numbers, each with its schedule row");
  assert.equal(new Set(main.map((d) => d.ref)).size, refs.size, "every manufacturing component is numbered once");
  const legMark = main.find((d) => d.part === "legs")!;
  const [x, , z] = legMark.edges[0][0];
  const onALeg = parts.find((p) => p.id === "legs")!.pieces!.some((pc) => Math.abs(pc.center[0] - x) < 1e-6 && Math.abs(pc.center[2] - z) < 1e-6);
  assert.ok(onALeg, "the legs' number sits on a leg, not in the empty middle between them");
});

test("readable component names: a file's name is replaced by what the part is", () => {
  assert.equal(rowLabel("01_classic_two_seater_sofa_part3", "", "frame", "en"), "Base frame");
  assert.equal(rowLabel("Left_Armrest", "", "armrest", "en"), "Left Armrest");
  assert.equal(rowLabel("Gold_Handle", "", "carving", "en"), "Decorative carving");
  assert.equal(rowLabel("Mesh_12", "", "leg", "ar"), "رجل");
});
