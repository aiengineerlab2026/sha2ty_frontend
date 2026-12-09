import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangement, roomFor, sharesOrigin } from "../../collections/localGlb";

const piece = (x: number, z: number, w = 1, d = 1, h = 0.8, bottom = 0) => ({ width: w, depth: d, height: h, centre: [x, z] as [number, number], bottom });

test("pieces cut from one assembled room keep their arrangement, in a room sized around it", () => {
  const sofa = piece(-1, 0, 2.4, 0.9);
  const table = piece(-1, 1.5, 1.2, 0.6, 0.4);
  const vase = piece(-1, 1.5, 0.2, 0.2, 0.3, 0.4); // on the table
  assert.ok(sharesOrigin([sofa, table, vase]));
  const a = arrangement([sofa, table, vase], 0.5);
  assert.equal(a.width, 2.4 + 1); // the widest piece plus the margins
  assert.ok(Math.abs(a.places[1].z - a.places[0].z - 1.5) < 1e-6); // the table stays 1.5 m in front of the sofa
  assert.equal(a.places[2].y, 0.4); // the vase stays on the table
  assert.equal(a.places[0].x, 1.7); // the sofa's left edge at the margin
});

test("separate files (each at its own origin) are not taken for an arrangement", () => {
  assert.equal(sharesOrigin([piece(0, 0), piece(0.1, 0), piece(0, 0.2)]), false);
});

test("loose pieces get a room big enough to find free spots; a big room stays as it is", () => {
  const pieces = [piece(0, 0, 2.4, 1), piece(0, 0, 2, 1), piece(0, 0, 1, 1)];
  const grown = roomFor(pieces, { width: 2, depth: 2 })!;
  assert.ok(grown.width * grown.depth >= 5.4 * 2.5 - 0.5 && Math.min(grown.width, grown.depth) >= 3.4);
  assert.equal(roomFor(pieces, { width: 8, depth: 8 }), null);
});
