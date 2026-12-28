import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dishUnitMargin, formatPercent, marginPercent, parseDishes, parseMoney, parseSummary, periodQuery, profitFigures,
  readDishSort, readPeriod, seriesWithProfit, statementLines, toCsv, validateExpense, vietnamDay,
} from "../src/lib/finance.ts";

// 23/12/2026 01:30 in Vietnam is still 22/12 in UTC.
const now = new Date("2026-12-22T18:30:00Z");

test("vietnamDay uses Vietnam time", () => {
  assert.equal(vietnamDay(now), "2026-12-23");
});

test("readPeriod presets", () => {
  assert.deepEqual(readPeriod({ period: "today" }, now), { preset: "today", from: "2026-12-23", to: "2026-12-23", days: 1, today: "2026-12-23" });
  assert.equal(readPeriod({ period: "yesterday" }, now).from, "2026-12-22");
  assert.equal(readPeriod({ period: "yesterday" }, now).to, "2026-12-22");
  assert.equal(readPeriod({ period: "7d" }, now).from, "2026-12-17");
  assert.equal(readPeriod({}, now).from, "2026-11-24");
  assert.equal(readPeriod({}, now).days, 30);
  assert.equal(readPeriod({ period: "this_month" }, now).from, "2026-12-01");
  const last = readPeriod({ period: "last_month" }, now);
  assert.deepEqual([last.from, last.to], ["2026-11-01", "2026-11-30"]);
  assert.equal(readPeriod({ period: "this_year" }, now).from, "2026-01-01");
  const january = readPeriod({ period: "last_month" }, new Date("2027-01-10T03:00:00Z"));
  assert.deepEqual([january.from, january.to], ["2026-12-01", "2026-12-31"]);
});

test("readPeriod custom ranges are checked", () => {
  const custom = readPeriod({ period: "custom", from: "2026-12-01", to: "2026-12-10" }, now);
  assert.deepEqual([custom.from, custom.to, custom.days], ["2026-12-01", "2026-12-10", 10]);
  assert.equal(readPeriod({ period: "custom", from: "2026-12-10", to: "2027-02-01" }, now).to, "2026-12-23");
  assert.equal(readPeriod({ period: "custom", from: "2026-12-10", to: "2026-12-01" }, now).preset, "30d");
  assert.equal(readPeriod({ period: "custom", from: "2026-02-30", to: "2026-03-01" }, now).preset, "30d");
  assert.equal(readPeriod({ period: "custom", from: "2020-01-01", to: "2026-12-23" }, now).days, 366);
  assert.equal(readPeriod({ period: "bogus" }, now).preset, "30d");
  assert.equal(periodQuery(custom), "period=custom&from=2026-12-01&to=2026-12-10");
  assert.equal(periodQuery(readPeriod({ period: "7d" }, now)), "period=7d");
});

test("parseMoney reads Vietnamese amounts", () => {
  assert.equal(parseMoney("45.000"), 45000);
  assert.equal(parseMoney("45,000"), 45000);
  assert.equal(parseMoney(" 1 250 000đ "), 1250000);
  assert.equal(parseMoney("22000 VND"), 22000);
  assert.equal(parseMoney(0), 0);
  assert.equal(parseMoney(""), null);
  assert.equal(parseMoney("-5000"), null);
  assert.equal(parseMoney("12,5"), 125); // no fractions of a đồng: separators are thousands separators
  assert.equal(parseMoney("abc"), null);
  assert.equal(parseMoney("200000000001"), null);
  assert.equal(parseMoney("150000", 100000), null);
});

test("margins follow the example of the specification", () => {
  // Gà rán: sold 45.000, cost 22.000 → profit 23.000, margin 51,11%.
  assert.deepEqual(dishUnitMargin(45000, null, 22000), { selling: 45000, profit: 23000, margin: 51.11 });
  assert.equal(formatPercent(51.11), "51,11%");
  assert.deepEqual(dishUnitMargin(45000, 39000, 22000), { selling: 39000, profit: 17000, margin: 43.59 });
  assert.deepEqual(dishUnitMargin(45000, null, null), { selling: 45000, profit: null, margin: null });
  assert.equal(marginPercent(10, 0), null);
  assert.equal(marginPercent(-50, 200), -25);
  assert.equal(formatPercent(null), "—");
});

test("profit figures from the database totals", () => {
  const summary = parseSummary({
    bucket: "day",
    totals: { orders: "3", revenue: "240000", cost: 174000, refund: "100000" },
    expenses: "300000",
    categories: [{ category: "utilities", amount: "300000" }],
    series: [{ date: "2026-12-23", orders: 3, revenue: "240000", cost: "174000", expenses: "300000" }],
  });
  const figures = profitFigures(summary);
  assert.equal(figures.grossProfit, 66000);
  assert.equal(figures.netProfit, -234000);
  assert.equal(figures.grossMargin, 27.5);
  assert.equal(figures.netMargin, -97.5);
  assert.equal(figures.averageOrder, 80000);
  assert.deepEqual(seriesWithProfit(summary.series)[0], { date: "2026-12-23", orders: 3, revenue: 240000, cost: 174000, expenses: 300000, grossProfit: 66000, netProfit: -234000 });
  assert.equal(parseSummary(null).totals.revenue, 0);
  assert.equal(profitFigures(parseSummary(null)).grossMargin, null);
});

test("dish rows and sorts", () => {
  const dishes = parseDishes({ total: "1", rows: [{ product_id: "x", name: "Gà", quantity: "2", revenue: "90000", cost: "44000", profit: "46000", margin: "51.11", uncosted: 0 }] });
  assert.equal(dishes.total, 1);
  assert.equal(dishes.rows[0].margin, 51.11);
  assert.equal(parseDishes({ rows: [{ name: "Món", margin: null }] }).rows[0].margin, null);
  assert.equal(readDishSort("margin_desc"), "margin_desc");
  assert.equal(readDishSort("drop table"), "profit_desc");
});

test("validateExpense", () => {
  const ok = validateExpense({ title: "  Tiền   điện ", amount: "1.200.000", category: "utilities", spentOn: "2026-12-20", note: " " }, now);
  assert.deepEqual(ok, { expense: { title: "Tiền điện", amount: 1200000, category: "utilities", spentOn: "2026-12-20", note: "" } });
  assert.ok("error" in validateExpense({ title: "A", amount: "1000", category: "other", spentOn: "2026-12-20" }, now));
  assert.ok("error" in validateExpense({ title: "Điện", amount: "0", category: "other", spentOn: "2026-12-20" }, now));
  assert.ok("error" in validateExpense({ title: "Điện", amount: "1000", category: "gifts", spentOn: "2026-12-20" }, now));
  assert.ok("error" in validateExpense({ title: "Điện", amount: "1000", category: "other", spentOn: "2027-02-01" }, now));
  assert.ok("expense" in validateExpense({ title: "Thuê tháng 1", amount: "1000", category: "rent", spentOn: "2027-01-05" }, now));
});

test("toCsv keeps negative numbers and neutralises formulas", () => {
  const csv = toCsv(["Món", "Lợi nhuận"], [["=HYPERLINK(1)", -12000], [null, 5]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes(`"'=HYPERLINK(1)",-12000`));
  assert.ok(csv.includes(`"",5`));
});

test("the income statement adds up, keeps costs negative and leaves out parts that are 0 in both periods", () => {
  const summary = (totals, expenses, categories) => ({ bucket: "day", expense_count: 1, series: [], expenses, categories,
    totals: { orders: 1, quantity: 1, gross: 0, discount: 0, refund: 0, delivery: 0, sponsored: 0, revenue: 0, cost: 0, uncosted: 0, ...totals } });
  const now = summary({ gross: 1000, discount: 100, revenue: 900, cost: 300 }, 250, [{ category: "internet", amount: 50 }, { category: "rent", amount: 200 }]);
  const before = summary({ gross: 500, refund: 20, revenue: 480 }, 10, [{ category: "other", amount: 10 }]);
  const lines = statementLines(now, before);
  assert.deepEqual(lines.map((line) => [line.key, line.value, line.previous]), [
    ["gross", 1000, 500], ["discount", -100, 0], ["refund", 0, -20], ["revenue", 900, 480], ["cost", -300, 0],
    ["gross-profit", 600, 480], ["expenses", -250, -10], ["expense-rent", -200, 0], ["expense-internet", -50, 0], ["expense-other", 0, -10],
    ["net-profit", 350, 470],
  ]);
  const alone = statementLines(now, null);
  assert.ok(alone.every((line) => line.previous === null));
  assert.ok(!alone.some((line) => line.key === "refund"));
});
