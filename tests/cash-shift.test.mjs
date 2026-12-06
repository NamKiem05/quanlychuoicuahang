import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cashDifference, isShiftGatedPage, maxRangeDays, shiftRange, totalsByPerson, maxCountedCash, maxOpeningCash, parseMoney, shiftDuration } from "../src/lib/cash-shift.ts";

test("amounts typed with or without thousand separators", () => {
  for (const text of ["500000", "500.000", "500,000", "500 000", " 500.000đ ", "500.000 VND"]) assert.equal(parseMoney(text, maxOpeningCash), 500000, text);
  assert.equal(parseMoney("0", maxOpeningCash), 0);
  assert.equal(parseMoney("1.250.000", maxOpeningCash), 1250000);
});

test("anything that is not a whole amount in range is refused", () => {
  for (const text of ["", " ", "-5000", "12.5", "50.00", "abc", "1e6", "5..000", null, 42]) assert.equal(parseMoney(text, maxOpeningCash), null, String(text));
  assert.equal(parseMoney("1.000.000.001", maxOpeningCash), null);
  assert.equal(parseMoney("1.000.000.001", maxCountedCash), 1000000001);
});

test("the limits are the ones of the database", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202612060006_store_cash_shifts.sql", import.meta.url), "utf8");
  assert.match(sql, new RegExp(`opening_cash_vnd between 0 and ${maxOpeningCash}`));
  assert.match(sql, new RegExp(`counted_cash_vnd between 0 and ${maxCountedCash}`));
});

test("difference between counted and expected cash", () => {
  assert.deepEqual(cashDifference(800000, 800000), { kind: "match", amount: 0 });
  assert.deepEqual(cashDifference(800000, 820000), { kind: "over", amount: 20000 });
  assert.deepEqual(cashDifference(800000, 750000), { kind: "short", amount: 50000 });
});

test("shift duration in words", () => {
  const at = (minutes) => new Date(Date.UTC(2026, 11, 6, 1, 0) + minutes * 60000).toISOString();
  assert.equal(shiftDuration(at(0), at(0)), "dưới 1 phút");
  assert.equal(shiftDuration(at(0), at(45)), "45 phút");
  assert.equal(shiftDuration(at(0), at(120)), "2 giờ");
  assert.equal(shiftDuration(at(0), at(135)), "2 giờ 15 phút");
});

test("counting the drawer note by note", async () => {
  const { banknotes, banknoteTotal, parseNoteCount } = await import("../src/lib/cash-shift.ts");
  assert.deepEqual([...banknotes], [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000]);
  assert.equal(banknoteTotal({}), 0);
  assert.equal(banknoteTotal({ 500000: "2", 50000: "3", 2000: " 4 ", 1000: "" }), 1158000);
  assert.equal(banknoteTotal({ 10000: "-1" }), null);
  assert.equal(banknoteTotal({ 10000: "1.5" }), null);
  assert.equal(parseNoteCount("100001"), null);
  assert.equal(parseNoteCount("0"), 0);
});

test("spending and handover limits match migration 202612060007", async () => {
  const { expectedCash, maxSpentCash } = await import("../src/lib/cash-shift.ts");
  const sql = readFileSync(new URL("../supabase/migrations/202612060007_cash_shift_spending_handover.sql", import.meta.url), "utf8");
  assert.match(sql, new RegExp(`cash_spent_vnd between 0 and ${maxSpentCash}`));
  assert.match(sql, /v_expected := s\.opening_cash_vnd \+ t\.cash_vnd - p_spent_cash;/);
  assert.equal(expectedCash(2000000, 450000, 50000), 2400000);
});

test("short amounts and change against the previous shift", async () => {
  const { compactMoney, percentChange } = await import("../src/lib/cash-shift.ts");
  assert.equal(compactMoney(18750000), "18,75 tr");
  assert.equal(compactMoney(1200000000), "1,2 tỷ");
  assert.equal(compactMoney(850000), "850k");
  assert.equal(compactMoney(0), "0₫");
  assert.equal(percentChange(112, 100), 12);
  assert.equal(percentChange(92, 100), -8);
  assert.equal(percentChange(50, 0), null);
  assert.equal(percentChange(50, null), null);
});

test("after opening a shift only the gated order boards are allowed as the way back", () => {
  assert.equal(isShiftGatedPage("/dashboard/table-orders"), true);
  assert.equal(isShiftGatedPage("/dashboard/online-orders"), true);
  assert.equal(isShiftGatedPage("https://evil.example/dashboard/table-orders"), false);
  assert.equal(isShiftGatedPage("//evil.example"), false);
  assert.equal(isShiftGatedPage("toString"), false);
  assert.equal(isShiftGatedPage(undefined), false);
});

test("shift history range: last 7 days by default, Vietnam days, never after today, at most maxRangeDays", () => {
  const now = new Date("2026-12-06T18:30:00Z"); // 01:30 on 07/12 in Vietnam
  const fallback = shiftRange(undefined, undefined, now);
  assert.equal(fallback.to, "2026-12-07");
  assert.equal(fallback.from, "2026-12-01");
  assert.equal(fallback.start, "2026-11-30T17:00:00.000Z");
  assert.equal(fallback.end, "2026-12-07T17:00:00.000Z");
  assert.deepEqual([shiftRange("2026-12-05", "2026-12-02", now).from, shiftRange("2026-12-05", "2026-12-02", now).to], ["2026-12-02", "2026-12-05"]);
  assert.equal(shiftRange("2026-12-01", "2027-01-01", now).to, "2026-12-07");
  assert.equal(shiftRange("2026-02-30", "2026-12-03", now).from, "2026-11-27");
  const long = shiftRange("2025-01-01", "2026-12-07", now);
  assert.equal((Date.parse(long.to) - Date.parse(long.from)) / 86_400_000, maxRangeDays - 1);
});

test("closed shifts are added up per member, most cash short first", () => {
  const rows = totalsByPerson([
    { user_id: "a", expected_cash_vnd: 100_000, counted_cash_vnd: 90_000, cash_collected_vnd: 100_000, transfer_collected_vnd: 50_000 },
    { user_id: "b", expected_cash_vnd: 200_000, counted_cash_vnd: 200_000, cash_collected_vnd: 200_000, transfer_collected_vnd: 0 },
    { user_id: "a", expected_cash_vnd: 50_000, counted_cash_vnd: 70_000, cash_collected_vnd: 50_000, transfer_collected_vnd: 0 },
    { user_id: "b", expected_cash_vnd: 80_000, counted_cash_vnd: 50_000, cash_collected_vnd: 80_000, transfer_collected_vnd: 10_000 },
  ]);
  assert.deepEqual(rows, [
    { userId: "b", shifts: 2, cash: 280_000, transfer: 10_000, short: 30_000, over: 0 },
    { userId: "a", shifts: 2, cash: 150_000, transfer: 50_000, short: 10_000, over: 20_000 },
  ]);
});
