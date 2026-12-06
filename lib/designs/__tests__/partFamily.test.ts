import assert from "node:assert/strict";
import { test } from "node:test";
import { partFamily } from "../woodTargets";

test("a part's family decides the actions offered on it", () => {
  assert.equal(partFamily("Leg", true, null), "wood");
  assert.equal(partFamily("Door", true, "paint"), "wood"); // painted board: still wood
  assert.equal(partFamily("Top", false, "glass"), "glass");
  assert.equal(partFamily("مرآة", false, null), "glass");
  assert.equal(partFamily("Frame", false, "metal"), "metal");
  assert.equal(partFamily("Table top", false, "marble"), "stone");
  assert.equal(partFamily("Seat Cushion", false, "fabric"), "fabric");
  assert.equal(partFamily("Thing", false, null), "fabric");
});
