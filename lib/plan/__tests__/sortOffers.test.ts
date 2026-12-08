import assert from "node:assert/strict";
import { test } from "node:test";
import { sortOffers } from "../pricing";

const bid = (id: string, price: number, days: number, extra: object = {}) => ({ id, vendor_id: id, status: "submitted", price, days, price_basis: "total" as const, quantity: null, ...extra });

test("sorts offers by the request's total, not the quoted price", () => {
  // 600 per piece × 2 = 1200 is dearer than 1000 for both, though 600 < 1000.
  const bids = [bid("a", 600, 10, { price_basis: "per_item" }), bid("b", 1000, 20)];
  assert.deepEqual(sortOffers(bids, "price", 2, () => null, null).map((b) => b.id), ["b", "a"]);
  assert.deepEqual(sortOffers(bids, "days", 2, () => null, null).map((b) => b.id), ["a", "b"]);
});

test("rating sorts highest first, unrated last; the chosen bid stays first and declined ones last", () => {
  const bids = [bid("x", 1, 1), bid("y", 2, 2), bid("z", 3, 3), bid("r", 0, 0, { status: "rejected" })];
  const rating = (v: string) => ({ y: 4.8, z: 3.9 })[v] ?? null;
  assert.deepEqual(sortOffers(bids, "rating", 1, rating, null).map((b) => b.id), ["y", "z", "x", "r"]);
  assert.deepEqual(sortOffers(bids, "price", 1, rating, "z").map((b) => b.id), ["z", "x", "y", "r"]);
});
