import assert from "node:assert/strict";
import { test } from "node:test";
import { area, fitsInside, type Outline } from "../glyphs";
import { DECORATIONS, decorationOutline, MARGIN, placeCutouts } from "../letterLamp";
import { minLongestSide, shopperReady, furnitureType } from "../../plan/categories";

const rect = (w: number, h: number): Outline => ({ outer: [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], holes: [] });

test("decorations are closed, counter-clockwise and about their size", () => {
  for (const kind of DECORATIONS) {
    const d = decorationOutline(kind, 0.1, 0.2, 0.02);
    assert.ok(area(d.outer) > 0, kind);
    const xs = d.outer.map((p) => p[0]);
    assert.ok(Math.max(...xs) - Math.min(...xs) <= 0.041 && Math.max(...xs) - Math.min(...xs) > 0.015, kind);
  }
});

test("the name and the decorations are cut inside the letter, clear of its edges and of each other", () => {
  const body = [rect(0.2, 0.3)];
  const name = [rect(0.03, 0.15)]; // a tall vertical name, any size: scaled to fit
  const { cuts, dropped } = placeCutouts(body, name, ["star", "moon", "heart"]);
  assert.deepEqual(dropped, []);
  assert.equal(cuts.length, 4);
  for (const c of cuts) assert.ok(fitsInside(c, body[0]));
  // Every cut-out keeps a bridge of material to the edge.
  for (const c of cuts) for (const [x, y] of c.outer) assert.ok(Math.abs(x) < 0.1 - MARGIN / 2 && Math.abs(y) < 0.15 - MARGIN / 2);
});

test("what cannot fit is left out and listed, never cut through an edge", () => {
  const { cuts, dropped } = placeCutouts([rect(0.02, 0.02)], [rect(0.05, 0.05)], ["star"]);
  assert.deepEqual(cuts, []);
  assert.deepEqual(dropped, ["name", "star"]);
});

test("small lights are not hidden from shoppers by the furniture size rule", () => {
  const lamp = { title: "Name lamp", thumbnail: "x.webp", width_m: 0.15, height_m: 0.2, depth_m: 0.04, category: "lighting" };
  assert.ok(shopperReady(lamp));
  assert.ok(!shopperReady({ ...lamp, category: "furniture", title: "Chair" })); // a 20 cm chair is a mis-scaled model
  assert.equal(minLongestSide({ title: "أباجورة خشب" }), 0.08); // found by its name
  assert.equal(furnitureType("Night light lamp"), "lighting");
});
