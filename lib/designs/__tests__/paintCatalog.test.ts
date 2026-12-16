import test from "node:test";
import assert from "node:assert/strict";
import { findShades, muted, PAINT_FAMILIES, PAINT_SHADES, shadeName, SHEENS, sheenOf } from "../paintCatalog";

test("every shade is a muted colour with one code, a name in both languages and a family", () => {
  for (const s of PAINT_SHADES) {
    assert.match(s.hex, /^#[0-9a-f]{6}$/);
    assert.match(s.code, /^(RAL \d{4}|NCS S \d{4}-[YRBG](\d{2}[YRBG])?)$/);
    assert.ok(muted(s.hex), s.code);
    assert.match(s.ar, /[؀-ۿ]/);
    assert.ok(shadeName(s).length <= 80); // backend PartMaterial.color_name
  }
  for (const key of ["code", "hex", "name", "ar"] as const) assert.equal(new Set(PAINT_SHADES.map((s) => s[key])).size, PAINT_SHADES.length, key);
  for (const f of PAINT_FAMILIES) assert.ok(findShades("", f.id).length >= 4, f.id);
  assert.equal(muted("#ff0000"), false);
});

test("found by name or code, in Arabic or English", () => {
  const codes = (q: string) => findShades(q, null).map((s) => s.code);
  assert.deepEqual(codes("7016"), ["RAL 7016"]);
  assert.deepEqual(codes("ral7016"), ["RAL 7016"]);
  assert.deepEqual(codes("gray anthracite"), ["RAL 7016"]);
  assert.deepEqual(codes("زيتوني"), ["RAL 6003"]);
  assert.ok(codes("ابيض").length >= 5); // typed without the hamza
  assert.deepEqual(findShades("7016", "white"), []);
});

test("a saved roughness reads back as the sheen it was saved with", () => {
  for (const s of SHEENS) assert.equal(sheenOf(s.roughness).id, s.id);
  assert.equal(sheenOf(undefined).id, "satin");
});
