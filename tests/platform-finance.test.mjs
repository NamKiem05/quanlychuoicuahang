import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chartRange, dueDay, isDue, parsePlatformMonths, parsePlatformSummary, platformExpenseCategories, validatePlatformExpense } from "../src/lib/platform-finance.ts";
import { canOpen, permissionForPath } from "../src/lib/platform-permissions.ts";

const now = new Date("2026-12-31T18:30:00Z"); // 01/01/2027 01:30 in Vietnam

test("profit is revenue less expenses; refunds of uncounted money stay out of it", () => {
  const summary = parsePlatformSummary({ revenue: "98000", payments: 2, expenses: "60000", expense_count: 1, outside_refunds: { amount: 77000, count: 1 } });
  assert.equal(summary.profit, 38000);
  assert.equal(summary.margin, 38.78);
  assert.deepEqual(summary.outsideRefunds, { amount: 77000, count: 1 });
  assert.equal(parsePlatformSummary({ revenue: 0, expenses: 5000 }).margin, null);
  assert.equal(parsePlatformMonths([{ month: "2027-01-01", revenue: "10", expenses: "30", payments: 1 }])[0].profit, -20);
});

test("the chart covers twelve months ending with the period", () => {
  assert.deepEqual(chartRange({ to: "2027-01-31" }), { from: "2026-02-01", to: "2027-01-31" });
  assert.deepEqual(chartRange({ to: "2020-03-05" }), { from: "2020-01-01", to: "2020-03-05" });
});

test("a monthly item falls on its day, the last day of short months, never after today", () => {
  assert.equal(dueDay("2027-02-01", 31, "2027-03-10"), "2027-02-28");
  assert.equal(dueDay("2027-01-01", 5, "2027-01-20"), "2027-01-05");
  assert.equal(dueDay("2027-01-01", 25, "2027-01-20"), "2027-01-20");
  assert.equal(isDue("2027-01-01", 25, "2027-01-20"), false);
  assert.equal(isDue("2026-12-01", 25, "2027-01-20"), true);
  assert.equal(isDue("2027-02-01", 31, "2027-02-28"), true);
});

test("expense form rules", () => {
  const good = { title: " Máy  chủ ", amount: "1.250.000", category: "servers", spentOn: "2027-01-01", note: "" };
  assert.deepEqual(validatePlatformExpense(good, now), { expense: { title: "Máy chủ", amount: 1250000, category: "servers", spentOn: "2027-01-01", note: "" } });
  for (const bad of [{ title: "x" }, { amount: "0" }, { amount: "abc" }, { category: "rent" }, { category: "toString" }, { spentOn: "2027-01-02" }, { spentOn: "2027-02-30" }, { note: "x".repeat(501) }]) {
    assert.ok("error" in validatePlatformExpense({ ...good, ...bad }, now), JSON.stringify(bad));
  }
});

test("the categories match the database", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202701010004_platform_finance.sql", import.meta.url), "utf8");
  const lists = [...sql.matchAll(/check \(category in \(\s*([^)]+)\)/g)].map((match) => match[1].match(/[a-z_]+/g));
  assert.equal(lists.length, 2);
  for (const list of lists) assert.deepEqual(list, Object.keys(platformExpenseCategories));
});

test("only finance.view opens the finance pages", () => {
  assert.equal(permissionForPath("/admin/finance/expenses"), "finance.view");
  assert.equal(canOpen(["billing.view", "reports.view", "system.manage"], "/admin/finance"), false);
  assert.equal(canOpen(["*"], "/admin/finance"), true);
});
