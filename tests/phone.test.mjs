import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupPhone, normalizePhone } from "../src/lib/phone.ts";

test("Vietnamese mobiles: 10 digits from 03/05/07/08/09, +84 and 84 forms become 0…", () => {
  assert.equal(normalizePhone("0901234567"), "0901234567");
  assert.equal(normalizePhone(" 090 123-4567 "), "0901234567");
  assert.equal(normalizePhone("(+84) 90.123.4567"), "0901234567");
  assert.equal(normalizePhone("84901234567"), "0901234567");
  for (const prefix of ["03", "05", "07", "08", "09"]) assert.equal(normalizePhone(`${prefix}12345678`), `${prefix}12345678`);
});

test("foreign numbers need + and a country code other than 84, 8 to 15 digits", () => {
  assert.equal(normalizePhone("+44 7911 123456"), "+447911123456");
  assert.equal(normalizePhone("+1 (415) 555-2671"), "+14155552671");
  assert.equal(normalizePhone("+12345678"), "+12345678");
  assert.equal(normalizePhone("+1234567890123456"), null);
});

test("random or malformed numbers are refused", () => {
  for (const phone of ["23534533544353", "0123456789", "0201234567", "090123456", "09012345678", "1234567", "09x1234567", "++84901234567", "84+901234567", "+84 123", "+840901234567", "", "   ", null, undefined, 42]) {
    assert.equal(normalizePhone(phone), null, String(phone));
  }
});

test("lookups keep what was typed when it is not a valid number (orders saved before the rule)", () => {
  assert.equal(lookupPhone("+84 901 234 567"), "0901234567");
  assert.equal(lookupPhone(" 0123 456 789 "), "0123 456 789");
});
