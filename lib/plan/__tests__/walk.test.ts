import assert from "node:assert/strict";
import { test } from "node:test";
import { onFloor } from "../walk";

const living: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4]];
const bedroom: [number, number][] = [[4.2, 0], [8, 0], [8, 4], [4.2, 4]]; // a 20 cm wall between them

test("walking stays on the rooms' floor, through doorways between rooms but never out past them", () => {
  assert.equal(onFloor(2, 2, [living]), true);
  assert.equal(onFloor(4.1, 2, [living, bedroom]), true); // in the doorway, inside the wall's thickness
  assert.equal(onFloor(5, 2, [living, bedroom]), true);
  assert.equal(onFloor(-1, 2, [living, bedroom]), false); // out of the building
  assert.equal(onFloor(2, 4.6, [living]), false);
});
