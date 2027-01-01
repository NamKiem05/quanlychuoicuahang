import assert from "node:assert/strict";
import test from "node:test";
import { addDays, dayLabel, readCareNote, signalDetail, vietnamToday } from "../src/lib/store-care.ts";

// 01:00 on 2 January in Vietnam, still 1 January in UTC.
const now = new Date("2027-01-01T18:00:00Z");

test("days are Vietnam days", () => {
  assert.equal(vietnamToday(now), "2027-01-02");
  assert.equal(dayLabel("2027-01-01T18:00:00Z"), "02/01/2027");
  assert.equal(dayLabel("2027-01-09"), "09/01/2027");
  assert.equal(addDays("2027-02-28", 1), "2027-03-01");
});

test("a care note needs an outcome, a text and a day after today", () => {
  const input = { outcome: "reached", note: "  Quán bận, gọi lại  ", next: "2027-01-03" };
  assert.deepEqual(readCareNote(input, now), { outcome: "reached", note: "Quán bận, gọi lại", next: "2027-01-03" });
  assert.equal(readCareNote({ ...input, next: "" }, now)?.next, null);
  for (const wrong of [{ outcome: "sold" }, { outcome: "toString" }, { note: " a " }, { note: "x".repeat(1001) }, { next: "2027-01-02" }, { next: "2027-02-30" }, { next: "2027-07-02" }, { next: "soon" }])
    assert.equal(readCareNote({ ...input, ...wrong }, now), null, JSON.stringify(wrong));
  assert.ok(readCareNote({ ...input, next: "2027-07-01" }, now));
});

test("signals are explained with the store's own figures", () => {
  const store = { plan_until: "2027-01-05T05:00:00Z", last_order_at: "2026-12-20T18:00:00Z", before: 12, recent: 4, created_at: "2026-12-27T18:00:00Z" };
  assert.equal(signalDetail("plan", store, now), "Hết hạn ngày 05/01/2027");
  assert.equal(signalDetail("plan", { ...store, plan_until: "2026-12-30T05:00:00Z" }, now), "Đã hết hạn ngày 30/12/2026");
  assert.equal(signalDetail("no_orders", store, now), "12 ngày không có đơn");
  assert.equal(signalDetail("dropping", store, now), "7 ngày qua 4 đơn, 7 ngày trước đó 12 đơn");
  assert.equal(signalDetail("setup", store, now), "Mở quán 5 ngày, chưa có món đang bán");
});
