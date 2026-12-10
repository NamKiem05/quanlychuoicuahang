import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAccountProfile } from "../src/lib/account-profile.ts";

test("account name is trimmed and inner spaces collapsed; empty or too long is refused", () => {
  assert.deepEqual(parseAccountProfile("  Nguyễn   Văn  An ", ""), { ok: true, displayName: "Nguyễn Văn An", phone: null });
  for (const name of ["", "   ", null, undefined, 42]) assert.equal(parseAccountProfile(name, "").ok, false);
  assert.equal(parseAccountProfile("a".repeat(80), "").ok, true);
  assert.equal(parseAccountProfile("a".repeat(81), "").ok, false);
});

test("phone follows the shared contact rule (src/lib/phone.ts); empty clears it", () => {
  assert.deepEqual(parseAccountProfile("An", "090 123-4567"), { ok: true, displayName: "An", phone: "0901234567" });
  assert.deepEqual(parseAccountProfile("An", "(+84) 90.123.4567"), { ok: true, displayName: "An", phone: "0901234567" });
  assert.deepEqual(parseAccountProfile("An", "   "), { ok: true, displayName: "An", phone: null });
  for (const phone of ["1234567", "1234567890123456", "09x1234567", "++84901234567", "84+901234567", "23534533544353"]) assert.equal(parseAccountProfile("An", phone).ok, false, phone);
});
