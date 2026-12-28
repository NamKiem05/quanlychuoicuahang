import assert from "node:assert/strict";
import { test } from "node:test";
import { changeRatio, previousPeriod, readPeriod } from "../src/lib/finance.ts";
import { groupDailyOrders, orderAxis } from "../src/app/(merchant)/dashboard/overview-period.ts";

const now = new Date("2026-12-27T03:00:00Z");
const days = (from, count) => Array.from({ length: count }, (_, index) => {
  const date = new Date(`${from}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + index);
  return { day: date.toISOString().slice(0, 10), total: 1 };
});

test("the dashboard falls back to the last 7 days", () => {
  assert.deepEqual(readPeriod({}, now, "7d"), { preset: "7d", from: "2026-12-21", to: "2026-12-27", days: 7, today: "2026-12-27" });
  assert.equal(readPeriod({ period: "custom", from: "2026-12-30", to: "2026-12-01" }, now, "7d").preset, "7d");
  assert.equal(readPeriod({ period: "nope" }, now).preset, "30d");
});

test("12 months: from the first day of the month 11 months ago", () => {
  assert.deepEqual(readPeriod({ period: "12m" }, now), { preset: "12m", from: "2026-01-01", to: "2026-12-27", days: 361, today: "2026-12-27" });
  const leap = readPeriod({ period: "12m" }, new Date("2028-02-29T03:00:00Z"));
  assert.equal(leap.from, "2027-03-01");
  assert.ok(leap.days <= 366);
});

test("previous period is the same number of days just before", () => {
  assert.deepEqual(previousPeriod(readPeriod({ period: "7d" }, now)), { from: "2026-12-14", to: "2026-12-20" });
  assert.deepEqual(previousPeriod(readPeriod({ period: "today" }, now)), { from: "2026-12-26", to: "2026-12-26" });
  // November has 30 days: the 30 days before it.
  assert.deepEqual(previousPeriod(readPeriod({ period: "last_month" }, now)), { from: "2026-10-02", to: "2026-10-31" });
});

test("change from the previous period", () => {
  assert.equal(changeRatio(150, 100), 0.5);
  assert.equal(changeRatio(50, 100), -0.5);
  assert.equal(changeRatio(100, 0), null);
  // A smaller loss is an increase, a bigger one a decrease.
  assert.equal(changeRatio(-50, -100), 0.5);
  assert.equal(changeRatio(-150, -100), -0.5);
  assert.equal(changeRatio(50, -100), 1.5);
});

test("order bars: by day, week or month", () => {
  const week = groupDailyOrders(days("2026-12-21", 7));
  assert.equal(week.unit, "ngày");
  assert.equal(week.bars.length, 7);
  assert.equal(week.bars[0].label, "21/12");

  const month = groupDailyOrders(days("2026-11-28", 30));
  assert.equal(month.unit, "tuần");
  // 28/11/2026 is a Saturday: its week starts on Monday 23/11.
  assert.equal(month.bars[0].key, "2026-11-23");
  assert.equal(month.bars[0].total, 2);
  assert.equal(month.bars.reduce((sum, bar) => sum + bar.total, 0), 30);
  assert.ok(month.bars.length <= 14);

  const year = groupDailyOrders(days("2026-01-01", 361));
  assert.equal(year.unit, "tháng");
  assert.equal(year.bars.length, 12);
  assert.equal(year.bars[1].title, "Tháng 02/2026");
  assert.equal(year.bars[1].total, 28);
});

test("the order axis uses whole, round steps and always reaches the peak", () => {
  assert.deepEqual(orderAxis(1).ticks, [2, 1, 0]);
  assert.deepEqual(orderAxis(7).ticks, [8, 6, 4, 2, 0]);
  for (let peak = 1; peak <= 3000; peak++) {
    const { max, ticks } = orderAxis(peak);
    assert.ok(max >= peak && ticks.every(Number.isInteger) && ticks.length >= 3 && ticks.length <= 6, String(peak));
  }
});
