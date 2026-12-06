import assert from "node:assert/strict";
import { test } from "node:test";
import { hexToHsv, hsvToHex } from "../colour";

test("hex and HSV convert both ways", () => {
  assert.equal(hsvToHex(0, 1, 1), "#ff0000");
  assert.equal(hsvToHex(120, 1, 1), "#00ff00");
  assert.equal(hsvToHex(0, 0, 0), "#000000");
  for (const hex of ["#1e293b", "#c8a27a", "#ffffff", "#8a8f93", "#3b82f6"]) assert.equal(hsvToHex(...hexToHsv(hex)), hex);
});
