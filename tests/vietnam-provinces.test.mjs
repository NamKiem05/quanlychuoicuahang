import assert from "node:assert/strict";
import { test } from "node:test";
import { findProvince, findWard, vietnamProvinces } from "../src/lib/vietnam-provinces.ts";

test("34 provinces, the codes allowed by stores_province_code_valid", () => {
  assert.deepEqual(vietnamProvinces.map((province) => province.code).sort((a, b) => a - b), [
    1, 4, 8, 11, 12, 14, 15, 19, 20, 22, 24, 25, 31, 33, 37, 38, 40, 42, 44, 46,
    48, 51, 52, 56, 66, 68, 75, 79, 80, 82, 86, 91, 92, 96]);
  assert.equal(findProvince("1")?.label, "Hà Nội");
  assert.equal(findProvince(79)?.label, "Hồ Chí Minh");
});

test("unknown or malformed province codes are refused", () => {
  for (const value of ["", "2", "abc", "1.5", " 1", null, undefined, 999]) assert.equal(findProvince(value), null);
});

test("a ward counts only inside its own province", () => {
  const hanoi = findProvince(1);
  assert.equal(findWard(hanoi, "634")?.name, "Phường Tây Mỗ");
  assert.equal(findWard(findProvince(79), "634"), null);
  assert.equal(findWard(null, "634"), null);
  assert.equal(findWard(hanoi, ""), null);
});
