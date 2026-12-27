import assert from "node:assert/strict";
import test from "node:test";
import { isRefundReceiptPath } from "../src/lib/refund-receipt.ts";

const store = "090e81cf-a9c6-498a-8a90-486cd8a84247";
const file = "6d000000-0000-4000-8000-000000000001";

test("a receipt is a webp, jpg or png named by a uuid in the store's own folder", () => {
  for (const extension of ["webp", "jpg", "png"]) assert.equal(isRefundReceiptPath(store, `${store}/${file}.${extension}`), true);
});

test("another store's folder, a nested path, another type or a bad store id is refused", () => {
  assert.equal(isRefundReceiptPath(store, `6b000000-0000-4000-8000-000000000002/${file}.webp`), false);
  assert.equal(isRefundReceiptPath(store, `${store}/x/${file}.webp`), false);
  assert.equal(isRefundReceiptPath(store, `${store}/${file}.pdf`), false);
  assert.equal(isRefundReceiptPath(store, `${store}/../${file}.webp`), false);
  assert.equal(isRefundReceiptPath(store, ""), false);
  assert.equal(isRefundReceiptPath(".*", `.*/${file}.webp`), false);
});
