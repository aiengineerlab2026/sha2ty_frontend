import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { partsTable } from "../../designs/viewParts";

test("the report's parts table measures real sizes on the furniture's axes (rotation and scale included), quantities and added parts' offsets", () => {
  const root = new Group();
  root.scale.set(0.01, 0.01, 0.01); // the file in centimetres: 1 unit = 1 cm
  const add = (name: string, w: number, h: number, d: number, at: [number, number, number], color = "#d9c3a5") => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial({ color }));
    mesh.name = name;
    mesh.position.set(...at);
    root.add(mesh);
    return mesh;
  };
  const side = add("side", 2, 180, 48, [-59, 90, 0]);
  const door = add("door", 40, 160, 2, [0, 90, 25]);
  door.rotation.y = Math.PI / 2; // turned: still 40 × 160 × 2 along its own axes
  const leg = add("leg", 4, 10, 4, [-50, 5, 20], "#222222");
  const leg2 = add("leg", 4, 10, 4, [50, 5, 20], "#222222");
  const handle = add("handle", 2, 20, 3, [15, 100, 27]);
  const shelf = add("Shelf 1", 40, 1.8, 45, [0, 80, 0]);
  root.updateMatrixWorld(true);
  const rows = partsTable({
    slots: [{ id: "side", mesh: side }, { id: "door", mesh: door }, { id: "legs", mesh: leg }, { id: "legs", mesh: leg2 }, { id: "handle", mesh: handle }, { id: "shelf_1", mesh: shelf }],
    names: new Map([["side", "Left side"], ["door", "Door"], ["legs", "Leg"], ["handle", "Handle"], ["shelf_1", "Shelf 1"]]),
    added: [{ id: "shelf_1", type: "shelf", size: [40, 1.8, 45], center: [0, 80, 0], space: [[-20, 10, -23], [20, 170, 23]] }],
    mpu: new Vector3(0.01, 0.01, 0.01),
    edits: { door: { color: "#ffffff", roughness: 0.8, material: { kind: "wood", name: "Oak veneer", wood_type: "mdf", thickness_mm: 18, finish: { name: "Walnut", wood_type: "veneer" } } as never } },
    accessories: new Set(["handle"]),
    whole: new Vector3(1.2, 1.8, 0.5),
  });
  const row = (id: string) => rows.find((r) => r.id === id)!;
  // Turned a quarter: its 40 cm side now runs front to back (the furniture's axes, not the piece's own).
  assert.deepEqual([row("door").width, row("door").height, row("door").depth, row("door").thickness], [2, 160, 40, 2]);
  assert.equal(row("door").material, "Oak veneer");
  assert.equal(row("door").color, "#ffffff");
  // The wood chosen in the editor, as saved: board, thickness, surface, finish; nothing where nothing was chosen.
  assert.deepEqual([row("door").kind, row("door").board, row("door").board_mm, row("door").surface, row("door").surface_type, row("door").finish], ["wood", "mdf", 18, "Walnut", "veneer", "matte"]);
  assert.deepEqual([row("side").kind, row("side").board, row("side").finish], [null, null, null]);
  // Pictures for the main parts only, numbered in order.
  assert.deepEqual(rows.filter((r) => r.pic !== null).map((r) => r.pic), rows.filter((r) => r.main).map((_, i) => i));
  assert.equal(row("handle").pic, null);
  assert.equal(row("legs").quantity, 2); // two alike pieces: one row, ×2
  assert.equal(row("side").color, "#d9c3a5");
  assert.equal(row("handle").shown, false); // on the door: listed, not numbered
  assert.equal(row("legs").shown, false); // too small to point at
  const s = row("shelf_1");
  assert.ok(s.added && s.shown);
  assert.equal(s.n, rows.length); // added parts last
  assert.deepEqual(s.offsets, { top: 89.1, bottom: 69.1, right: 0, left: 0, front: 0.5, back: 0.5 });
  assert.deepEqual(rows.map((r) => r.n), rows.map((_, i) => i + 1));
});

test("part names in Arabic, in Arabic word order; the vendor's own Arabic name first; hardware is not a main part", async () => {
  const { arabicName, isFitting, mainName } = await import("../../designs/partNames");
  assert.equal(arabicName("Left cabinet side"), "جانب خزانة أيسر");
  assert.equal(arabicName("Center wood grain door"), "باب خشبي أوسط");
  assert.equal(arabicName("Upper drawer front"), "واجهة درج علوي");
  assert.equal(arabicName("Internal vertical partition_1"), "فاصل رأسي داخلي 1");
  assert.equal(arabicName("Plain back panel"), "لوح خلفي سادة");
  assert.equal(arabicName("Door", "ضلفة"), "ضلفة");
  assert.equal(arabicName("رف 2"), "رف 2");
  assert.equal(mainName(arabicName("Left wood grain door")), "باب خشبي");
  for (const hw of ["Center door lock key ring", "Left door handle mounting foot", "Drawer slide", "مقبض 1", "مفصلة الباب"]) assert.ok(isFitting(hw), hw);
  for (const part of ["Left wood grain door", "Mirror surround top", "رف 2", "زخرفة 1"]) assert.ok(!isFitting(part), part);
  for (const fit of ["Central hanging rail", "rail_right_upper hanging rail", "Upper sliding track", "LED strip", "led_left_1", "Light strip", "قضيب تعليق", "شريط إضاءة"]) assert.ok(isFitting(fit), fit);
  for (const part of ["Door frame top rail", "Geometric sliding door finish area 1"]) assert.ok(!isFitting(part), part); // a frame's rail is a board
  const { isSoft } = await import("../../designs/partNames");
  for (const soft of ["Mattress", "Bed_blanket_1", "Left pillow", "مرتبة", "مخدة 2", "البطانية"]) assert.ok(isSoft(soft), soft);
  for (const part of ["Headboard", "Bed frame", "Seat cushion", "مقعد"]) assert.ok(!isSoft(part), part);
});
