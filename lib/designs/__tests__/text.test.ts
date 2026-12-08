import assert from "node:assert/strict";
import { test } from "node:test";
import { area, fitsInside, outlines, simplify, toMetres, traceLoops } from "../glyphs";
import { cleanText, duplicateText, maxIncision, normalizeText, splitOrphans, textDirection, textIssues, textLines, textSpec } from "../text";

/** A w×h coverage map from rows of "#" (ink) and "." (paper). */
const bitmap = (rows: string[]) => ({ w: rows[0].length, h: rows.length, alpha: rows.flatMap((r) => [...r].map((c) => (c === "#" ? 255 : 0))) });

test("Arabic text: direction, bidi controls removed, joiners kept", () => {
  assert.equal(textDirection("محمد"), "rtl");
  assert.equal(textDirection("Omar محمد"), "ltr");
  assert.equal(textDirection("123 سارة"), "rtl"); // digits are weak: the first letter decides
  assert.equal(cleanText("‮سارة‬  \n Sara"), "سارة Sara");
  assert.equal(cleanText("لا‍م"), "لا‍م"); // a zero-width joiner shapes Arabic on purpose
});

test("vertical text keeps each Arabic letter with its marks, in reading order", () => {
  // "مُحَمَّد": the damma, fatha and shadda belong to their letters; four letters, top to bottom as read.
  assert.deepEqual(textLines("مُحَمَّد", "vertical"), ["مُ", "حَ", "مَّ", "د"]);
  assert.deepEqual(textLines("Sa ra", "vertical"), ["S", "a", "r", "a"]); // spaces are not stacked
  assert.deepEqual(textLines("نور Noor", "horizontal"), ["نور Noor"]); // one line: the browser shapes and orders it
  assert.deepEqual(textLines("   ", "vertical"), []);
});

test("tracing finds a ring as one outline with one hole, wound for THREE.Shape", () => {
  const { w, h, alpha } = bitmap([
    "........",
    ".######.",
    ".#....#.",
    ".#....#.",
    ".######.",
    "........",
  ]);
  const shapes = outlines(traceLoops(alpha, w, h));
  assert.equal(shapes.length, 1);
  assert.equal(shapes[0].holes.length, 1);
  const { shapes: m, width, height } = toMetres(shapes, 4, 0.04); // 4 px tall = 4 cm
  assert.ok(area(m[0].outer) > 0, "outline counter-clockwise (y up)");
  assert.ok(area(m[0].holes[0]) < 0, "hole clockwise");
  assert.ok(Math.abs(height - 0.04) < 0.004 && Math.abs(width - 0.06) < 0.004, `${width} × ${height}`);
});

test("separate letters are separate outlines; a dot inside a counter is solid again", () => {
  const { w, h, alpha } = bitmap([
    ".........",
    ".#####.#.",
    ".#...#.#.",
    ".#.#.#.#.",
    ".#...#.#.",
    ".#####.#.",
    ".........",
  ]);
  const shapes = outlines(traceLoops(alpha, w, h));
  assert.equal(shapes.length, 3); // the ring, the dot inside it, the bar
  assert.equal(shapes.filter((s) => s.holes.length === 1).length, 1);
});

test("simplify keeps a circle round with far fewer points", () => {
  const circle = Array.from({ length: 400 }, (_, i) => [Math.cos((i / 400) * Math.PI * 2) * 100, Math.sin((i / 400) * Math.PI * 2) * 100] as [number, number]);
  const s = simplify(circle, 0.5);
  assert.ok(s.length < 80 && s.length > 12, `${s.length} points`);
  assert.ok(Math.abs(Math.abs(area(s)) - Math.PI * 100 * 100) / (Math.PI * 10000) < 0.01);
});

test("a cut-out fits inside a body only when clear of its edges", () => {
  const square = (x: number, y: number, s: number) => ({ outer: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] as [number, number][], holes: [] });
  assert.ok(fitsInside(square(2, 2, 2), square(0, 0, 10)));
  assert.ok(!fitsInside(square(9, 9, 2), square(0, 0, 10)));
});

test("saved text is kept in range, and older styles read as wooden ones", () => {
  const e = normalizeText({ id: "a", target: "door", text: "  Sara ", size: 5, depth: -1, rotation: -90, normal: [0, 0, 2], style: "carved", finish: "walnut" });
  assert.equal(e.text, "Sara");
  assert.equal(e.size, 0.6);
  assert.equal(e.depth, 0.0005);
  assert.equal(e.rotation, 270);
  assert.deepEqual(e.normal, [0, 0, 1]);
  assert.equal(e.align, "center");
  assert.equal(e.finish, "walnut");
  const incised = normalizeText({ id: "b", target: "top", text: "x", style: "incised", finish: "gold" });
  assert.equal(incised.incision, "visual"); // never claimed as cut geometry unless the cut was made
  assert.equal(incised.finish, "match"); // an incision is always in the part's own wood
  assert.equal(normalizeText({ id: "c", target: "t", text: "x", style: "engraved", engraving: "geometry" }).style, "incised");
  assert.equal(normalizeText({ id: "c", target: "t", text: "x", style: "engraved", engraving: "geometry" }).incision, "geometry");
  assert.equal(normalizeText({ id: "d", target: "t", text: "x", style: "illuminated" }).style, "raised");
  const { placed, orphans } = splitOrphans([e, { ...e, id: "c", target: "gone" }], new Set(["door"]));
  assert.deepEqual([placed.map((x) => x.id), orphans.map((x) => x.id)], [["a"], ["c"]]);
});

test("an incision always leaves wood under the letters", () => {
  assert.ok(Math.abs(maxIncision(0.018) - 0.012) < 1e-9); // an 18 mm board: 6 mm stays (a third)
  assert.ok(Math.abs(maxIncision(0.006) - 0.003) < 1e-9); // thin: at least 3 mm stays
  const deep = normalizeText({ id: "a", target: "t", text: "x", style: "incised", depth: 0.015 });
  assert.deepEqual(textIssues(deep, { inside: true, overlaps: false, thickness: 0.018 }), ["too_deep"]);
  assert.deepEqual(textIssues(deep, { inside: false, overlaps: true, thickness: null }), ["outside", "overlap"]);
});

test("a duplicate sits beside the original on the same surface", () => {
  const e = normalizeText({ id: "a", target: "door", text: "Sara", size: 0.05, position: [0.1, 0.5, 0.02], normal: [0, 0, 1] });
  const d = duplicateText(e, "b");
  assert.equal(d.id, "b");
  assert.equal(d.position[2], 0.02); // still on the face
  assert.ok(Math.abs(d.position[1] - (0.5 - 0.07)) < 1e-9); // one and a half letters lower
});

test("the report reads the text exactly, with sizes and placement in millimetres", () => {
  const e = normalizeText({ id: "a", target: "door", text: "مُحَمَّد", style: "incised", size: 0.04, depth: 0.002, font: "naskh", orientation: "vertical", width: 0.032, height: 0.15, placement: { from_left: 0.2, from_bottom: 0.45, thickness: 0.018 } });
  const spec = textSpec(e, "Left door");
  assert.equal(spec.text, "مُحَمَّد");
  assert.equal(spec.direction, "rtl");
  assert.equal(spec.font, "Naskh");
  assert.deepEqual([spec.letter_height_mm, spec.depth_mm, spec.width_mm, spec.height_mm], [40, 2, 32, 150]);
  assert.deepEqual([spec.from_left_mm, spec.from_bottom_mm, spec.thickness_mm], [200, 450, 18]);
  assert.equal(spec.incision, "visual");
  assert.equal(spec.finish, "Same wood as the part");
});

test("a text colour is kept when valid and dropped otherwise", () => {
  assert.equal(normalizeText({ id: "a", target: "t", text: "x", color: "#AA3300" }).color, "#aa3300");
  assert.equal(normalizeText({ id: "a", target: "t", text: "x", color: "red" }).color, undefined);
  assert.equal(normalizeText({ id: "a", target: "t", text: "x", color: null }).color, undefined); // none: the wood as it is
  assert.equal(textSpec(normalizeText({ id: "a", target: "t", text: "x", style: "incised", color: "#1e3a8a" }), "Top").color, "#1e3a8a"); // paint in the cut
});
