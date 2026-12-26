import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanAccountNumber, normalizeHolderName, refundAccountError } from "../src/lib/refund-account.ts";

const banks = ["VCB", "ICB", "MB"];

test("holder name becomes capitals without accents", () => {
  assert.equal(normalizeHolderName("Nguyễn Văn Á"), "NGUYEN VAN A");
  assert.equal(normalizeHolderName("đỗ  trí   nam"), "DO TRI NAM");
  assert.equal(normalizeHolderName("  le thi-hoa 2"), "LE THIHOA ");
});

test("account number keeps digits typed with spaces or dots", () => {
  assert.equal(cleanAccountNumber("0123 456.789-0"), "01234567890");
});

test("each field is checked", () => {
  const ok = { holder: "Nguyễn Văn A", account: "0123456789", bank: "VCB" };
  assert.equal(refundAccountError(ok, banks), null);
  assert.equal(refundAccountError({ ...ok, holder: "A" }, banks), "holder");
  assert.equal(refundAccountError({ ...ok, account: "12345" }, banks), "account");
  assert.equal(refundAccountError({ ...ok, account: "12345abc90" }, banks), "account");
  assert.equal(refundAccountError({ ...ok, bank: "" }, banks), "bank");
  assert.equal(refundAccountError({ ...ok, bank: "XYZ" }, banks), "bank");
});
