import assert from "node:assert/strict";
import { test } from "node:test";
import { capturePlan, complexity, connectedPieces, cutRows, endDiameters, kindOf, missingComponents, schedule, stateDims, upholsteryDimsOf, type Box, type PartInput, type V3 } from "../workOrder";

const box = (min: V3, max: V3): Box => ({ min, max });
const sz = (b: Box): V3 => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
const part = (id: string, name: string, b: Box, extra: Partial<PartInput> = {}): PartInput => ({
  id, name, nameAr: name, box: b, size: sz(b), quantity: 1, pieces: null, moving: null, added: false, decorative: false, soft: false, fitting: false, material: null, carried: false, ...extra,
});
const corners = (b: Box): V3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);

/** A triangle soup of axis-aligned boxes (12 triangles each, indexed), as one mesh's world positions. */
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

// The dining chair of the report (request 7f3d74ad): seat, back, a fused "Legs" mesh (47.1 × 44.4 × 47.8 envelope)
// and the customer's added central support leg.
const legs = [[-0.235, -0.239], [0.196, -0.239], [-0.235, 0.199], [0.196, 0.199]].map(([x, z]) => box([x, 0, z], [x + 0.04, 0.444, z + 0.04]));
const fused = soup(legs);
const chair = () => [
  part("chair_base", "Chair Base", box([-0.25, 0.444, -0.25], [0.25, 0.552, 0.255]), { material: "fabric" }),
  part("legs", "Legs", box([-0.235, 0, -0.239], [0.236, 0.444, 0.239]), { material: "wood", pieces: connectedPieces(fused.pos, fused.idx) }),
  part("chair_back", "Chair Back", box([-0.24, 0.553, 0.19], [0.241, 0.827, 0.255]), { material: "fabric" }),
  part("added_leg_1", "Leg 1", box([-0.02, 0.32, -0.02], [0.02, 0.44, 0.019]), { added: true, addedType: "leg", material: "wood" }),
];

test("a fused legs mesh is split into its legs: length × cross-section, never a 44.4 cm board thickness", () => {
  const pieces = connectedPieces(fused.pos, fused.idx)!;
  assert.equal(pieces.length, 4);
  for (const p of pieces) {
    assert.ok(Math.abs(p.length - 0.444) < 1e-3);
    assert.ok(Math.abs(p.cross[0] - 0.04) < 1e-3 && Math.abs(p.cross[1] - 0.04) < 1e-3);
  }
  const rows = schedule(chair());
  const legRows = rows.filter((r) => r.kind === "leg");
  const main = legRows.find((r) => !r.added)!;
  assert.equal(main.quantity, 4);
  assert.deepEqual(main.dims, { length: 44.4, cross_a: 4, cross_b: 4 });
  assert.ok(!("thickness" in main.dims));
  const support = legRows.find((r) => r.added)!; // the customer's extra leg stays its own component
  assert.equal(support.quantity, 1);
  assert.equal(support.dims.length, 12);
  assert.ok(rows.every((r) => !(r.kind === "board" && (r.dims.thickness ?? 0) > 60)), "no board thicker than 6 cm");
});

test("a fused mesh returns each piece's own triangles, and a foot that touches its shaft stays one piece", () => {
  const pieces = connectedPieces(fused.pos, fused.idx)!;
  assert.equal(pieces.length, 4);
  for (const p of pieces) {
    const xs = (p.faces ?? []).map((i) => fused.pos[i * 3]);
    const ys = (p.faces ?? []).map((i) => fused.pos[i * 3 + 1]);
    assert.ok((p.faces ?? []).length >= 36);
    assert.ok(Math.max(...xs) - Math.min(...xs) < 0.05, "one leg, not the span of all four");
    assert.ok(Math.max(...ys) - Math.min(...ys) > 0.4);
    assert.equal(p.ends, null);
  }
  const joined = soup([box([0, 0, 0], [0.04, 0.2, 0.04]), box([0, 0.201, 0], [0.04, 0.44, 0.04])]);
  assert.equal(connectedPieces(joined.pos, joined.idx), null);
  const unnamed = part("mesh", "Frame", box([-0.235, 0, -0.239], [0.236, 0.444, 0.239]), { pieces: connectedPieces(fused.pos, fused.idx) });
  const [row] = schedule([unnamed]);
  assert.equal(row.kind, "leg");
  assert.equal(row.quantity, 4);
  assert.equal(row.dims.length, 44.4);
});

test("a round leg reports the diameter at each end, a square end does not", () => {
  const ring = (y: number, r: number, n = 24): V3[] => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a) * r, y, Math.sin(a) * r] as V3;
  });
  const ends = endDiameters([...ring(0, 0.02), ...ring(0.4, 0.03)], [0, 1, 0], [0, 0.2, 0], 0.4, [1, 0, 0], [0, 0, 1]);
  assert.ok(ends);
  assert.ok(Math.abs(ends.lower - 0.04) < 0.004 && Math.abs(ends.upper - 0.06) < 0.004);
  const square = connectedPieces(fused.pos, fused.idx)!;
  assert.ok(square.every((p) => p.ends == null));
});

test("a fused group that cannot be told apart is an assembly envelope to verify, never cutting sizes", () => {
  const welded = part("legs", "Legs", box([-0.235, 0, -0.239], [0.236, 0.444, 0.239]), { pieces: null });
  assert.equal(kindOf(welded), "assembly");
  const [row] = schedule([welded]);
  assert.deepEqual(row.dims, { width: 47.1, height: 44.4, depth: 47.8 });
  assert.ok(row.envelope && !("thickness" in row.dims));
  const mixed = part("frame", "Legs", box([0, 0, 0], [0.5, 0.45, 0.5]), { pieces: [{ length: 0.44, cross: [0.04, 0.04], center: [0, 0, 0] }, { length: 0.4, cross: [0.4, 0.02], center: [0, 0, 0] }] });
  assert.equal(kindOf(mixed), "assembly"); // a seat frame fused with its legs: not separable
});

test("an angled leg is measured along itself, not by the box it leans in", () => {
  const lean = part("leg", "Leg 1", box([0, 0, 0], [0.29, 0.65, 0.08]), { shape: [0.7, 0.04, 0.04] });
  assert.equal(kindOf(lean), "leg");
  const [row] = schedule([lean]);
  assert.equal(row.envelope, false);
  assert.deepEqual(row.dims, { length: 70, cross_a: 4, cross_b: 4 });
  const top = part("top", "Tabletop", box([0, 0.63, 0], [1.9, 0.697, 0.6]), { shape: [1.9, 0.6, 0.067] });
  assert.equal(kindOf(top), "board");
  assert.equal(schedule([top])[0].dims.thickness, 67);
});

test("only identical parts share a schedule row; different shelves are separate rows", () => {
  const shelf = (id: string, w: number) => part(id, "Shelf", box([0, 0.5, 0], [w, 0.518, 0.45]));
  const rows = schedule([shelf("s1", 0.6), shelf("s2", 0.6), shelf("s3", 0.55)]);
  assert.deepEqual(rows.map((r) => [r.quantity, r.dims.length]), [[2, 60], [1, 55]]);
  assert.ok(rows.every((r) => r.kind === "board" && r.dims.thickness === 18));
});

test("complexity follows the structure, not the category: chair simple, bed medium, wardrobe complex", () => {
  assert.equal(complexity(chair(), 0), "simple");
  const bed = [part("head", "Headboard", box([-0.9, 0, -1], [0.9, 1.25, -0.9])), part("frame", "Frame", box([-0.9, 0, -1], [0.9, 0.41, 1.1])), part("mattress", "Mattress", box([-0.88, 0.41, -0.9], [0.88, 0.6, 1.1]), { soft: true })];
  assert.equal(complexity(bed, 0), "medium");
  assert.equal(complexity([...wardrobe()], 3), "complex");
  const plan = capturePlan("complex", { sliding: false, tall: true, storage: true });
  assert.deepEqual(plan.states.map((s) => s.key), ["closed", "interior"], "storage: exterior straight on, then its inside with the doors hidden");
  assert.equal(plan.states[0].camera, "ortho");
  assert.match(plan.states[1].title.ar, /بدون الأبواب للتوضيح/);
  assert.ok(plan.states[1].technical, "labelled a technical representation, never an operating state");
  const slide = capturePlan("complex", { sliding: true, tall: true });
  assert.equal(slide.states[1].key, "interior");
  assert.deepEqual(capturePlan("simple", { sliding: false, category: "dining chair", tall: false }).states.map((s) => s.key), ["main", "side"]);
  assert.deepEqual(capturePlan("medium", { sliding: false, tall: false, storage: false }).states.map((s) => s.key), ["main", "front"], "no extra view when nothing is hidden");
  assert.deepEqual(capturePlan("medium", { sliding: false, tall: true, storage: true }).states.map((s) => s.key), ["main", "side", "interior"], "a compact interior only when the inside is hidden");
});

// A two-bay wardrobe: sides, a divider, base, top, two shelves in the left bay, two doors.
function wardrobe(): PartInput[] {
  return [
    part("side_l", "Left side panel", box([-0.6, 0, -0.25], [-0.582, 2, 0.25])),
    part("side_r", "Right side panel", box([0.582, 0, -0.25], [0.6, 2, 0.25])),
    part("divider", "Vertical divider", box([-0.009, 0.1, -0.25], [0.009, 1.982, 0.23])),
    part("base", "Bottom panel", box([-0.582, 0.082, -0.25], [0.582, 0.1, 0.23])),
    part("top", "Top panel", box([-0.582, 1.982, -0.25], [0.582, 2, 0.23])),
    part("shelf_1", "Shelf", box([-0.582, 0.9, -0.25], [-0.009, 0.918, 0.23])),
    part("shelf_2", "Shelf", box([-0.582, 1.4, -0.25], [-0.009, 1.418, 0.23])),
    part("door_l", "Left door", box([-0.599, 0.083, 0.232], [-0.001, 1.999, 0.25]), { moving: "rotation" }),
    part("door_r", "Right door", box([0.001, 0.083, 0.232], [0.599, 1.999, 0.25]), { moving: "rotation" }),
  ];
}
const axesOf = () => [0, 1, 2] as [number, number, number];

test("closed view: overall sizes outside, a component number on the doors instead of their cutting size", () => {
  const parts = wardrobe();
  const rows = schedule(parts);
  const whole = box([-0.6, 0, -0.25], [0.6, 2, 0.25]);
  const dims = stateDims("closed", parts, rows, whole, (id) => corners(parts.find((p) => p.id === id)!.box), axesOf);
  const width = dims.find((d) => d.id === "overall:0")!;
  assert.equal(width.value, 120);
  assert.equal(width.chain, "x:bottom");
  assert.ok(width.rank > Math.max(...dims.filter((d) => d.chain === "x:bottom" && d !== width).map((d) => d.rank), -1), "overall outermost");
  assert.equal(dims.filter((d) => d.label === "width" && d.id.startsWith("door")).length, 0, "a door's cutting size is not on the assembly");
  const doors = rows.find((r) => r.group === "doors")!;
  assert.equal(doors.quantity, 2);
  assert.ok(dims.some((d) => d.marker && d.ref === doors.ref), "one number for the two identical doors");
});

test("opened view: compartment clear sizes from the boards, cutting sizes left off the assembly", () => {
  const parts = wardrobe();
  const rows = schedule(parts);
  const whole = box([-0.6, 0, -0.25], [0.6, 2, 0.25]);
  const dims = stateDims("open", parts, rows, whole, (id) => corners(parts.find((p) => p.id === id)!.box), axesOf);
  const widths = dims.filter((d) => d.label === "compartment_width").map((d) => d.value);
  assert.deepEqual(widths, [57.3, 57.3]); // side inner face to divider face, each bay
  const heights = dims.filter((d) => d.label === "compartment_height").map((d) => d.value);
  assert.deepEqual(heights, [80, 48.2, 56.4, 188.2]); // left bay between base, shelves and top; right bay full
  assert.equal(dims.filter((d) => !d.marker && d.label === "width").length, 0, "a shelf's cutting width is on its own drawing");
  assert.equal(dims.filter((d) => d.label === "thickness").length, 0);
  assert.ok(dims.some((d) => d.id === "overall:2" && d.value === 50));
  assert.ok(dims.some((d) => d.marker && d.ref === rows.find((r) => r.group === "shelves")!.ref));
});

test("chair main and side views: overall sizes, seat height from the floor, backrest, seat on the seat", () => {
  const parts = chair();
  const rows = schedule(parts);
  const whole = box([-0.25, 0, -0.25], [0.25, 0.827, 0.288]);
  const main = stateDims("main", parts, rows, whole, (id) => corners(parts.find((p) => p.id === id)!.box), axesOf);
  assert.deepEqual(main.filter((d) => d.id.startsWith("overall")).map((d) => d.value), [50, 82.7, 53.8]);
  assert.ok(main.some((d) => d.id.startsWith("chair_base") && d.label === "width"));
  const side = stateDims("side", parts, rows, whole, (id) => corners(parts.find((p) => p.id === id)!.box), axesOf);
  const seat = side.find((d) => d.label === "seat_height")!;
  assert.equal(seat.value, 55.2);
  assert.equal(seat.priority, 1);
  assert.ok(side.some((d) => d.id.startsWith("chair_back") && d.label === "height"));
  assert.ok(!side.some((d) => d.id.startsWith("overall")), "the overall sizes are on the main view, not repeated");
});

test("the interior depth is the cabinet's: opening clearance is its own labelled fact", async () => {
  const { constructionSpecs } = await import("../workOrder");
  const parts = wardrobe();
  const rows = schedule(parts);
  const whole = box([-0.6, 0, -0.25], [0.6, 2, 0.25]);
  const dims = stateDims("interior", parts, rows, whole, (id) => corners(parts.find((p) => p.id === id)!.box), axesOf);
  assert.equal(dims.find((d) => d.id === "overall:2")!.value, 50, "the closed cabinet's depth");
  const movers = [{ component: "door_l", type: "rotation" as const, axis: "y", hinge: "left" }, { component: "door_r", type: "rotation" as const, axis: "y", hinge: "right" }];
  const specs = constructionSpecs(parts, movers, rows, whole, 1.048, null, dims.filter((d) => d.label.startsWith("compartment")));
  const clearance = specs.find((x) => x.key === "open_clearance")!;
  assert.equal(clearance.value, 54.8, "how far the open doors reach beyond the cabinet");
  assert.equal(clearance.extra, 104.8);
  assert.equal(specs.find((x) => x.key === "hinged_doors")!.value, 2);
  assert.deepEqual(specs.filter((x) => x.key === "hinge_side").map((x) => x.value), ["left", "right"]);
  assert.ok(specs.some((x) => x.key === "hinge_count" && x.value === null), "what the model cannot tell is to be specified, not invented");
  assert.equal(specs.filter((x) => x.key === "compartment").length, 2);
});

test("a permanent upholstered part is drawn with its own sides, and soft bedding is not", () => {
  const seat = part("seat", "Seat", box([0, 0.4, 0], [0.52, 0.513, 0.56]), { material: "fabric" });
  const back = part("back", "Backrest", box([0, 0.55, -0.04], [0.5, 0.835, 0.028]), { material: "fabric" });
  const support = part("rail", "Seat rail", box([0, 0.38, 0], [0.48, 0.42, 0.04]), { material: "wood" });
  const rows = schedule([seat, back, support]);
  assert.deepEqual(cutRows(rows).map((r) => r.kind), ["assembly", "upholstery", "upholstery"]);
  const cushion = rows.find((r) => r.name === "Seat")!;
  assert.deepEqual(cushion.dims, { width: 52, depth: 56, thickness: 11.3 });
  assert.equal(cushion.envelope, false);
  const rest = rows.find((r) => r.name === "Backrest")!;
  assert.equal(rest.dims.thickness, 6.8);
  assert.equal(rest.dims.width, 50);
  assert.equal(rest.dims.height, 28.5);
  assert.deepEqual(upholsteryDimsOf([0.8, 0.7, 0.9]), { width: 80, height: 70, depth: 90 });
  const mattress = part("m", "Mattress", box([0, 0, 0], [1, 0.2, 2]), { soft: true, material: "fabric" });
  assert.equal(schedule([mattress]).length, 0);
  assert.equal(cutRows(schedule(chair())).filter((r) => r.kind === "leg").length, 2);
});

test("a grouped row keeps every part's own name", () => {
  const rows = schedule([part("side_left", "Left side panel", box([-0.6, 0, -0.25], [-0.582, 2, 0.25])), part("side_right", "Right side panel", box([0.582, 0, -0.25], [0.6, 2, 0.25]))]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].names, ["Left side panel", "Right side panel"]);
  assert.equal(rows[0].quantity, 2);
});

test("different sizes and different finishes stay separate rows, and an assembly is still drawn", () => {
  const leg = (id: string, length: number, finish?: string) => part(id, "Leg", box([0, 0, 0], [0.04, length, 0.04]), finish ? { finish } : {});
  const rows = schedule([leg("a", 0.7), leg("b", 0.7), leg("c", 0.55, "wood|#ffffff|")]);
  assert.equal(rows.filter((r) => r.kind === "leg").length, 2, "the two alike legs share a row; the shorter one does not");
  const brace = part("brace", "Support", box([0, 0, 0], [0.4, 0.4, 0.4]));
  assert.equal(schedule([brace])[0].kind, "assembly");
  assert.equal(cutRows(schedule([brace])).length, 1, "a solid piece that is not a flat board is still drawn");
});

test("drawings stored without every cut component's picture in place are made again, whatever their version", () => {
  const rows = schedule([
    part("side_left", "Left side panel", box([-0.6, 0, -0.25], [-0.582, 2, 0.25])),
    part("side_right", "Right side panel", box([0.582, 0, -0.25], [0.6, 2, 0.25])),
    part("shelf", "Shelf", box([-0.58, 1, -0.24], [0.58, 1.018, 0.24])),
  ]);
  const refs = cutRows(rows).map((r) => r.ref);
  assert.equal(refs.length, 2, "both side panels share one drawing");
  assert.deepEqual(missingComponents(rows, undefined), refs, "a server that dropped the field lost them all");
  assert.deepEqual(missingComponents(rows, [{ ref: refs[0], url: "https://files/P1.png" }]), [refs[1]]);
  assert.deepEqual(missingComponents(rows, [{ ref: refs[0], url: "" }, { ref: refs[1], url: "https://files/P2.png" }]), [refs[0]], "an upload that never finished");
  assert.deepEqual(missingComponents(rows, refs.map((ref) => ({ ref, url: `https://files/${ref}.png` }))), []);
  assert.deepEqual(missingComponents(rows, [{ ref: refs[0], views: [{ url: "https://files/P1-context.png" }, { url: "https://files/P1-isolated.png" }] }]), [refs[1]]);
  assert.deepEqual(missingComponents(rows, [{ ref: refs[0], views: [] }]), refs, "a card with no picture is not drawn");
});
