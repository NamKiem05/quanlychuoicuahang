import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePreparationMinutes } from "../src/lib/store-preparation.ts";

test("store preparation accepts whole minutes and explicit clearing", () => {
  for (const minutes of [1, 12, 15, 60, 240]) {
    assert.equal(parsePreparationMinutes(` ${minutes} `), minutes);
  }
  assert.equal(parsePreparationMinutes(""), null);
  for (const invalid of [null, undefined, 10, "0", "-5", "241", "1.5", "1e2", "10 phút"]) {
    assert.equal(parsePreparationMinutes(invalid), undefined);
  }
});
