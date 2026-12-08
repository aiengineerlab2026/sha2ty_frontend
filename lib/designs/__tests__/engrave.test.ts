import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, PlaneGeometry } from "three";
import { closed, cutInto, volume } from "../textGeometry";

test("a closed box is closed and measures its volume; an open plane is not closed", () => {
  const box = new BoxGeometry(0.4, 0.3, 0.02);
  assert.ok(closed(box));
  assert.ok(Math.abs(volume(box) - 0.4 * 0.3 * 0.02) < 1e-9);
  assert.ok(!closed(new PlaneGeometry(1, 1)));
});

test("engraving cuts a closed board and checks the volume it lost", () => {
  const board = new BoxGeometry(0.4, 0.3, 0.02); // front face at z = 0.01
  // A 10 × 4 cm "letter" block cut 3 mm deep from the front face (cutters start 2 mm above the face).
  const solid = new BoxGeometry(0.1, 0.04, 0.005);
  solid.translate(0, 0, 0.01 - 0.003 + 0.0025);
  const { geometry, result } = cutInto(board, [{ id: "t", solid, depth: 0.003 }]);
  assert.equal(result.t, "geometry");
  const lost = volume(board) - volume(geometry);
  assert.ok(Math.abs(lost - 0.1 * 0.04 * 0.003) < 2e-6, `lost ${lost}`);
});

test("an open mesh is never cut: the text is only drawn, and said so", () => {
  const plane = new PlaneGeometry(1, 1);
  const { geometry, result } = cutInto(plane, [{ id: "t", solid: new BoxGeometry(0.1, 0.1, 0.01), depth: 0.003 }]);
  assert.equal(result.t, "visual");
  assert.equal(geometry, plane);
});

test("a cutter that misses the part is not reported as cut", () => {
  const board = new BoxGeometry(0.4, 0.3, 0.02);
  const far = new BoxGeometry(0.1, 0.1, 0.01);
  far.translate(2, 0, 0);
  assert.equal(cutInto(board, [{ id: "t", solid: far, depth: 0.003 }]).result.t, "visual");
});

test("text placement: it lies on its part, aligned, and an overlap or an overhang is found", async () => {
  const { Mesh, MeshStandardMaterial } = await import("three");
  const { fitOnPart, alignShift } = await import("../textGeometry");
  const { normalizeText } = await import("../text");
  const board = new Mesh(new BoxGeometry(0.4, 0.3, 0.018), new MeshStandardMaterial());
  const at = (id: string, x: number, y: number) => normalizeText({ id, target: "door", text: "Sara", style: "raised", position: [x, y, 0.009], normal: [0, 0, 1] });
  const a = at("a", 0, 0);
  const fit = fitOnPart(a, { width: 0.12, height: 0.04 }, board, []);
  assert.ok(fit.inside, "inside");
  assert.ok(fit.thickness !== null && Math.abs(fit.thickness - 0.018) < 1e-4, `thickness ${fit.thickness}`);
  assert.ok(!fitOnPart(at("b", 0.17, 0), { width: 0.12, height: 0.04 }, board, []).inside, "past the edge");
  const others = [{ e: a, width: 0.12, height: 0.04 }];
  assert.ok(fitOnPart(at("c", 0.05, 0.01), { width: 0.12, height: 0.04 }, board, others).overlaps);
  assert.ok(!fitOnPart(at("d", 0, 0.1), { width: 0.12, height: 0.04 }, board, others).overlaps);
  // Alignment in reading order: an English text starts at its point (shifted right), an Arabic one ends there.
  assert.equal(alignShift({ align: "start", text: "Sara" }, 0.1), 0.05);
  assert.equal(alignShift({ align: "start", text: "سارة" }, 0.1), -0.05);
  assert.equal(alignShift({ align: "center", text: "x" }, 0.1), 0);
});
