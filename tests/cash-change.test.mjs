import assert from "node:assert/strict";
import { test } from "node:test";
import { cashSuggestions, readCash } from "../src/lib/cash-change.ts";

test("likely cash amounts start at the exact sum and never fall below it", () => {
  assert.deepEqual(cashSuggestions(65_000), [65_000, 70_000, 80_000, 100_000, 200_000]);
  assert.deepEqual(cashSuggestions(100_000), [100_000, 200_000, 500_000]);
  for (const due of [3_600, 47_500, 512_000]) assert.ok(cashSuggestions(due).every((value) => value >= due));
});

test("typed cash is read whatever the separators", () => {
  assert.equal(readCash("100.000₫"), 100_000);
  assert.equal(readCash(""), null);
  assert.equal(readCash("abc"), null);
});
