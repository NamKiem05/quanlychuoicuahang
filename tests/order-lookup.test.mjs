import assert from "node:assert/strict";
import test from "node:test";
import { isOrderLookupBlocked } from "../src/lib/order-lookup.ts";

test("only the database's lookup limit counts as blocked", () => {
  assert.equal(isOrderLookupBlocked({ code: "PT429" }), true);
  assert.equal(isOrderLookupBlocked({ code: "P0002" }), false);
  assert.equal(isOrderLookupBlocked({}), false);
  assert.equal(isOrderLookupBlocked(null), false);
});
