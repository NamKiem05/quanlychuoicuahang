import test from "node:test";
import assert from "node:assert/strict";
import { changeLines, formatChangeValue } from "../src/lib/security/data-change-labels.ts";

test("an update lists each changed column with its old and new value", () => {
  assert.deepEqual(changeLines("update", { price_vnd: { old: 40000, new: 41000 }, is_enabled: { old: false, new: true } }), [
    { label: "Giá", from: "40.000đ", to: "41.000đ" },
    { label: "Đang bật", from: "Không", to: "Có" },
  ]);
});

test("an insert lists the row's values without ids", () => {
  const lines = changeLines("insert", { id: "x", store_id: "y", account_number: "••••6789", bank_code: "VCB" });
  assert.deepEqual(lines, [{ label: "Số tài khoản", from: null, to: "••••6789" }, { label: "Ngân hàng", from: null, to: "VCB" }]);
});

test("values are shortened and unknown columns keep their name", () => {
  assert.equal(formatChangeValue("description", "a".repeat(100)), `${"a".repeat(80)}…`);
  assert.equal(formatChangeValue("x", null), "—");
  assert.equal(formatChangeValue("order_hours", { mon: ["08:00", "22:00"] }), '{"mon":["08:00","22:00"]}');
  assert.equal(changeLines("update", { something_new: { old: 1, new: 2 } })[0].label, "something_new");
  assert.match(formatChangeValue("valid_until", "2026-12-14T10:00:00+00:00"), /14\/12\/2026/);
});
