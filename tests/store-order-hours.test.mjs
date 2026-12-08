import assert from "node:assert/strict";
import { test } from "node:test";
import { dayWindows, getOrderHoursStatus, todayOrderHoursLabel, validateDayWindows } from "../src/lib/store-order-hours.ts";

// Vietnam local time → timestamp (UTC+7, no DST).
const at = (iso) => Date.parse(`${iso}+07:00`);
// 2026-12-01 is a Tuesday (weekday 2). Lunch and dinner windows on Tuesday only.
const split = [null, null, [[600, 840], [1020, 1320]], null, null, null, null];

test("legacy single window and new window lists are both read", () => {
  assert.deepEqual(dayWindows([480, 1260]), [[480, 1260]]);
  assert.deepEqual(dayWindows([[1020, 1320], [600, 840]]), [[600, 840], [1020, 1320]]);
  assert.deepEqual(dayWindows(null), []);
});

test("a store with a lunch break is open in each window and closed between them", () => {
  assert.equal(getOrderHoursStatus(split, at("2026-12-01T11:00:00")).open, true);
  assert.deepEqual(getOrderHoursStatus(split, at("2026-12-01T15:00:00")), { open: false, nextOpening: "17:00 hôm nay" });
  assert.equal(getOrderHoursStatus(split, at("2026-12-01T18:30:00")).open, true);
  assert.equal(getOrderHoursStatus(split, at("2026-12-01T22:00:00")).open, false);
});

test("a window past midnight stays open early the next day", () => {
  const night = [null, null, [[1080, 120]], null, null, null, null]; // Tuesday 18:00 → 02:00
  assert.equal(getOrderHoursStatus(night, at("2026-12-02T01:30:00")).open, true);
  assert.equal(getOrderHoursStatus(night, at("2026-12-02T02:30:00")).open, false);
});

test("the legacy format still decides opening", () => {
  const legacy = [null, null, [480, 1260], null, null, null, null];
  assert.equal(getOrderHoursStatus(legacy, at("2026-12-01T09:00:00")).open, true);
  assert.deepEqual(getOrderHoursStatus(legacy, at("2026-12-01T07:00:00")), { open: false, nextOpening: "08:00 hôm nay" });
});

test("windows of one day are validated", () => {
  assert.equal(validateDayWindows([[600, 840], [1020, 1320]]), null);
  assert.match(validateDayWindows([[600, 900], [840, 1320]]), /chồng nhau/);
  assert.match(validateDayWindows([[600, 600]]), /khác nhau/);
  assert.match(validateDayWindows([[1, 2], [3, 4], [5, 6], [7, 8]]), /tối đa 3/);
  assert.match(validateDayWindows([[1080, 120], [1200, 1300]]), /chồng nhau/); // past-midnight window covers the rest of the day
});

test("today's windows are listed in Vietnam time, and a day off gives null", () => {
  assert.equal(todayOrderHoursLabel(split, at("2026-12-01T06:00:00")), "10:00–14:00 · 17:00–22:00");
  // 23:30 on Monday in Vietnam: still Monday, a day off.
  assert.equal(todayOrderHoursLabel(split, at("2026-11-30T23:30:00")), null);
  // 00:30 on Tuesday in Vietnam is Monday 17:30 UTC: the Vietnam day decides.
  assert.equal(todayOrderHoursLabel(split, at("2026-12-01T00:30:00")), "10:00–14:00 · 17:00–22:00");
  assert.equal(todayOrderHoursLabel([null, null, [[1080, 120]], null, null, null, null], at("2026-12-01T12:00:00")), "18:00–02:00");
});
