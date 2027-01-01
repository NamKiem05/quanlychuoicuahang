import assert from "node:assert/strict";
import { test } from "node:test";
import { readRefundFilters, refundsCsv, vietnamToday } from "../src/lib/refunds.ts";
import { orderPaymentState } from "../src/lib/order-refunds.ts";
import { canOpenDashboardPath } from "../src/lib/store-permissions.ts";

// 2026-12-26 03:00 UTC = 10:00 in Vietnam; 2026-12-31 20:00 UTC is already 2027-01-01 there.
const now = Date.parse("2026-12-26T03:00:00Z");

test("Vietnam's date, not the server's", () => {
  assert.equal(vietnamToday(now), "2026-12-26");
  assert.equal(vietnamToday(Date.parse("2026-12-31T20:00:00Z")), "2027-01-01");
});

test("the refund tabs and dates are read safely from the URL", () => {
  assert.deepEqual(readRefundFilters({}, now), { tab: "due", from: "2026-12-01", to: "2026-12-26", page: 1, error: null });
  assert.deepEqual(readRefundFilters({ tab: "done", from: "2026-11-01", to: "2026-11-30", page: "3" }, now),
    { tab: "done", from: "2026-11-01", to: "2026-11-30", page: 3, error: null });
  // Anything else than "done" is the to-refund tab; a bad page is page 1.
  assert.equal(readRefundFilters({ tab: "x", page: "-2" }, now).tab, "due");
  assert.equal(readRefundFilters({ page: "abc" }, now).page, 1);
  assert.equal(readRefundFilters({ page: ["2", "9"] }, now).page, 2);
  // Impossible dates fall back to this month with a message; reversed or over a year are refused.
  const bad = readRefundFilters({ tab: "done", from: "2026-02-30", to: "2026-12-01" }, now);
  assert.equal(bad.from, "2026-12-01");
  assert.ok(bad.error);
  assert.ok(readRefundFilters({ tab: "done", from: "2026-12-10", to: "2026-12-01" }, now).error);
  // Up to 366 days counting both ends (a leap year fits); one day more is refused.
  assert.equal(readRefundFilters({ tab: "done", from: "2025-01-01", to: "2026-01-01" }, now).error, null);
  assert.ok(readRefundFilters({ tab: "done", from: "2025-01-01", to: "2026-01-02" }, now).error);
});

test("the CSV keeps formulas out and labels both kinds", () => {
  const csv = refundsCsv([
    { kind: "cancelled", row_id: "a", order_id: "a", public_code: "MO-1", customer_name: "=HYPERLINK(1)", customer_phone: "0900000000", order_status: "cancelled",
      total_vnd: 50000, amount_vnd: 50000, happened_at: "2026-12-26T03:00:00Z", recorded_by_name: "Chủ quán", reference: "FT123", note: "đã chuyển", total_count: 2, total_amount_vnd: 60000 },
    { kind: "partial", row_id: "b", order_id: "c", public_code: "MO-2", customer_name: null, customer_phone: null, order_status: "completed",
      total_vnd: 80000, amount_vnd: 10000, happened_at: "2026-12-26T04:00:00Z", recorded_by_name: null, reference: null, note: "giao thiếu", total_count: 2, total_amount_vnd: 60000 },
  ]);
  assert.ok(csv.startsWith("\uFEFF"));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /"Đơn hủy, hoàn toàn bộ"/);
  assert.match(lines[1], /"'=HYPERLINK\(1\)"/);
  assert.match(lines[2], /"Sau khi hoàn tất"/);
  assert.match(lines[2], /"10000"/);
});

test("only the owner and managers open the refund page", () => {
  const owner = ["orders.process", "payments.collect", "store.settings", "marketing.manage", "reports.view"];
  const cashier = ["orders.process", "orders.kitchen", "orders.handover", "orders.deliver", "payments.collect", "reports.view"];
  assert.equal(canOpenDashboardPath(owner, "/dashboard/refunds"), true);
  assert.equal(canOpenDashboardPath(owner, "/dashboard/refunds/export"), true);
  assert.equal(canOpenDashboardPath(cashier, "/dashboard/refunds"), false);
  assert.equal(canOpenDashboardPath(cashier, "/dashboard/refunds/export"), false);
  assert.equal(canOpenDashboardPath(["orders.deliver"], "/dashboard/refunds"), false);
});

test("a cancelled order never waits for its payment", () => {
  const order = { status: "pending", payment_method: "bank_transfer", payment_status: "awaiting_payment", total_vnd: 30000 };
  assert.equal(orderPaymentState(order), "awaiting_payment");
  for (const status of ["cancelled", "rejected"]) {
    assert.equal(orderPaymentState({ ...order, status }), "not_collected");
    assert.equal(orderPaymentState({ ...order, status, payment_status: "unpaid", payment_method: "cash_on_delivery" }), "not_collected");
    assert.equal(orderPaymentState({ ...order, status, payment_status: "paid" }), "refund_due");
    assert.equal(orderPaymentState({ ...order, status, payment_status: "paid", refunded_at: "2026-12-26T03:00:00Z" }), "refunded");
  }
  assert.equal(orderPaymentState({ ...order, status: "completed", payment_status: "paid" }), "paid");
});
