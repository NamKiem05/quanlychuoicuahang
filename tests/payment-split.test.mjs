import assert from "node:assert/strict";
import { test } from "node:test";
import { paymentSplitSegments, sharePercents } from "../src/lib/payment-split.ts";

test("shares add up to 100 and follow the money", () => {
  assert.deepEqual(sharePercents([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(sharePercents([300000, 100000]), [75, 25]);
  assert.deepEqual(sharePercents([0, 0]), [0, 0]);
  for (const amounts of [[1, 2], [7, 13, 29], [999999, 1]]) assert.equal(sharePercents(amounts).reduce((a, b) => a + b, 0), 100);
});

const line = (orders, amount) => ({ orders, amount });

test("transfer first, cash second; unknown only when there is some", () => {
  const view = paymentSplitSegments({ days: 7, transfer: line(3, 150000), cash: line(5, 350000), unknown: line(0, 0) });
  assert.deepEqual(view.segments.map((s) => [s.key, s.percent, s.orders]), [["transfer", 30, 3], ["cash", 70, 5]]);
  assert.equal(view.total, 500000);
  assert.equal(view.orders, 8);
  const withUnknown = paymentSplitSegments({ days: 7, transfer: line(1, 100), cash: line(1, 100), unknown: line(2, 200) });
  assert.deepEqual(withUnknown.segments.map((s) => [s.key, s.percent]), [["transfer", 25], ["cash", 25], ["unknown", 50]]);
});
