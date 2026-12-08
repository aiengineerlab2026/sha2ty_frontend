import assert from "node:assert/strict";
import { test } from "node:test";
import { Quaternion, Vector3 } from "three";
import { normalizeSlot, replacementPose, replacementText, slotFrame } from "../customText";
import { neonStrokes, strokes, thin } from "../neon";
import { textSpec } from "../text";

const bitmap = (rows: string[]) => ({ w: rows[0].length, h: rows.length, alpha: rows.flatMap((r) => [...r].map((c) => (c === "#" ? 255 : 0))) });

test("a vendor's slot settings are kept in range, and nothing set means not customisable", () => {
  assert.equal(normalizeSlot(null), null);
  const s = normalizeSlot({ default_text: "  NOOR ", geometry: "neon", height: 5, thickness: 0, anchor: "nowhere", lights: ["led", 3], color: "#FF00AA", max_width: -1 })!;
  assert.equal(s.default_text, "NOOR");
  assert.equal(s.geometry, "neon");
  assert.equal(s.height, 0.6);
  assert.equal(s.thickness, 0.0005);
  assert.equal(s.anchor, "center");
  assert.deepEqual(s.lights, ["led"]);
  assert.equal(s.color, "#ff00aa");
  assert.equal(s.max_width, null); // the part's own size
});

test("the customer's text starts from the vendor's defaults and is marked as replacing its part", () => {
  const slot = normalizeSlot({ default_text: "Sara", geometry: "neon", height: 0.1, thickness: 0.008, color: "#ff4fd8" })!;
  const e = replacementText(slot, "word", { text: "نور" });
  assert.equal(e.text, "نور");
  assert.equal(e.target, "word");
  assert.equal(e.replaces, true);
  assert.equal(e.geometry, "neon");
  assert.equal(e.size, 0.1);
  assert.equal(e.depth, 0.008);
  const spec = textSpec(e, "Lamp word");
  assert.equal(spec.replaces, "Lamp word");
  assert.equal(spec.geometry, "neon");
});

test("a lettering part's frame: the thinnest side faces front, letters read upright on its back face", () => {
  // A 60 × 20 × 2 cm plate facing +z, in metres (scale 1), the world's up is +y.
  const f = slotFrame({ min: [-0.3, 0, -0.01], max: [0.3, 0.2, 0.01] }, [1, 1, 1], [0, 1, 0], [0, 0, 1]);
  assert.deepEqual(f.normal, [0, 0, 1]);
  assert.deepEqual(f.up, [0, 1, 0]);
  assert.deepEqual(f.right, [1, 0, 0]);
  assert.deepEqual(f.back, [0, 0.1, -0.01]);
  assert.ok(Math.abs(f.width - 0.6) < 1e-9 && Math.abs(f.height - 0.2) < 1e-9);
});

test("new text is centred and shrunk to fit the space; an anchor pushes it to one side", () => {
  const slot = normalizeSlot({ anchor: "center" })!;
  const f = slotFrame({ min: [-0.3, 0, -0.01], max: [0.3, 0.2, 0.01] }, [1, 1, 1], [0, 1, 0], [0, 0, 1]);
  const wide = replacementPose(slot, f, [1, 1, 1], { width: 1.2, height: 0.1 });
  assert.equal(wide.k, 0.5); // twice too wide: half size
  assert.deepEqual(wide.position, [0, 0.1, -0.01]);
  assert.equal(wide.rotation, 0);
  const left = replacementPose({ ...slot, anchor: "left" }, f, [1, 1, 1], { width: 0.2, height: 0.1 });
  assert.equal(left.k, 1);
  assert.ok(Math.abs(left.position[0] - -0.2) < 1e-9); // its left edge on the space's left edge
});

test("a part lying on its side still gets upright letters (the turn about the normal)", () => {
  // The plate's up is the part's -x (its mesh was authored turned): the letters' up must land on -x.
  const f = slotFrame({ min: [-0.1, -0.3, -0.01], max: [0.1, 0.3, 0.01] }, [1, 1, 1], [-1, 0, 0], [0, 0, 1]);
  const pose = replacementPose(normalizeSlot({})!, f, [1, 1, 1], { width: 0.1, height: 0.05 });
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...pose.normal))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (pose.rotation * Math.PI) / 180));
  const up = new Vector3(0, 1, 0).applyQuaternion(q);
  assert.ok(up.distanceTo(new Vector3(-1, 0, 0)) < 1e-6, up.toArray().join(","));
});

test("neon: a bar thins to one stroke, a ring to one closed stroke", () => {
  const bar = bitmap([
    "............",
    ".##########.",
    ".##########.",
    ".##########.",
    "............",
  ]);
  const s1 = strokes(thin(bar.alpha, bar.w, bar.h), bar.w, bar.h);
  assert.equal(s1.length, 1);
  assert.equal(s1[0].closed, false);
  const ring = bitmap([
    "..........",
    "..######..",
    ".##....##.",
    ".#......#.",
    ".#......#.",
    ".##....##.",
    "..######..",
    "..........",
  ]);
  const s2 = strokes(thin(ring.alpha, ring.w, ring.h), ring.w, ring.h);
  assert.equal(s2.length, 1);
  assert.equal(s2[0].closed, true);
  const { width, height } = neonStrokes(ring.alpha, ring.w, ring.h, 8, 0.08); // 8 px = 8 cm
  assert.ok(width > 0.05 && width < 0.09 && height > 0.03 && height < 0.07, `${width} × ${height}`);
});
