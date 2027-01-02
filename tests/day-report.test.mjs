import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDayReport, parseShifts, paymentKey, reportDay, shiftIndex, tableLabel, validateShifts, vietnamMinutes } from "../src/lib/day-report.ts";

const shifts = [
  { name: "Ca sáng", start: "06:00", end: "14:00" },
  { name: "Ca chiều", start: "14:00", end: "22:00" },
];

function order(id, time, fields = {}) {
  return {
    id, public_code: `GD-${id}`, customer_name: "Khách", status: "completed", fulfillment: "pickup",
    payment_method: "cash_on_pickup", counter_payment_method: null, subtotal_vnd: 100000, discount_vnd: 0,
    delivery_fee_vnd: 0, total_vnd: 100000, created_at: `2026-12-04T${time}:00+07:00`,
    payment_confirmed_at: `2026-12-04T${time}:00+07:00`, ...fields,
  };
}

test("shift validation: names, times, duplicates and overlaps, overnight shifts", () => {
  assert.deepEqual(validateShifts([...shifts, { name: "", start: "", end: "" }]), { shifts });
  assert.match(validateShifts([{ name: "", start: "06:00", end: "08:00" }]).error, /tên/);
  assert.match(validateShifts([{ name: "A", start: "6:00", end: "08:00" }]).error, /giờ không hợp lệ/);
  assert.match(validateShifts([{ name: "A", start: "08:00", end: "08:00" }]).error, /khác giờ bắt đầu/);
  assert.match(validateShifts([{ name: "Ca 1", start: "06:00", end: "10:00" }, { name: "ca 1", start: "10:00", end: "12:00" }]).error, /trùng nhau/);
  assert.match(validateShifts([{ name: "A", start: "06:00", end: "12:00" }, { name: "B", start: "11:00", end: "15:00" }]).error, /trùng giờ/);
  // An overnight shift overlaps the early morning one it wraps into.
  assert.match(validateShifts([{ name: "Đêm", start: "22:00", end: "02:00" }, { name: "Sớm", start: "01:00", end: "05:00" }]).error, /trùng giờ/);
  assert.ok("shifts" in validateShifts([{ name: "Đêm", start: "22:00", end: "02:00" }, { name: "Sớm", start: "02:00", end: "06:00" }]));
  assert.match(validateShifts(Array.from({ length: 7 }, (_, i) => ({ name: `Ca ${i}`, start: `0${i}:00`, end: `0${i}:30` }))).error, /Tối đa/);
});

test("parseShifts keeps only well-formed shifts", () => {
  assert.deepEqual(parseShifts(null), []);
  assert.deepEqual(parseShifts([{ name: " Ca sáng ", start: "06:00", end: "14:00" }, { name: "x", start: "25:00", end: "1:00" }, "bad"]),
    [{ name: "Ca sáng", start: "06:00", end: "14:00" }]);
});

test("shiftIndex and Vietnam minutes, including an overnight shift", () => {
  assert.equal(vietnamMinutes("2026-12-04T01:30:00Z"), 8 * 60 + 30);
  assert.equal(shiftIndex(shifts, 6 * 60), 0);
  assert.equal(shiftIndex(shifts, 14 * 60), 1);
  assert.equal(shiftIndex(shifts, 22 * 60), -1);
  const night = [{ name: "Đêm", start: "22:00", end: "02:00" }];
  assert.equal(shiftIndex(night, 23 * 60), 0);
  assert.equal(shiftIndex(night, 60), 0);
  assert.equal(shiftIndex(night, 2 * 60), -1);
});

test("reportDay: today by default, no future day, day bounds in Vietnam time", () => {
  const now = new Date("2026-12-04T03:00:00Z");
  assert.equal(reportDay(undefined, now).day, "2026-12-04");
  assert.equal(reportDay("2026-12-05", now).day, "2026-12-04");
  assert.equal(reportDay("2026-02-30", now).day, "2026-12-04");
  const day = reportDay("2026-12-01", now);
  assert.equal(day.start, "2026-11-30T17:00:00.000Z");
  assert.equal(day.end, "2026-12-01T17:00:00.000Z");
  assert.equal(day.previous, "2026-11-30");
  assert.equal(day.next, "2026-12-02");
  assert.equal(reportDay(undefined, now).next, null);
});

test("payment keys split dine-in bills by how they were paid", () => {
  assert.equal(paymentKey({ payment_method: "bank_transfer" }), "bank_transfer");
  assert.equal(paymentKey({ payment_method: "pay_at_counter", counter_payment_method: "cash" }), "counter_cash");
  assert.equal(paymentKey({ payment_method: "pay_at_counter", counter_payment_method: "bank_transfer" }), "counter_bank_transfer");
  assert.equal(paymentKey({ payment_method: "pay_at_counter", counter_payment_method: null }), "counter_unknown");
});

test("buildDayReport: totals, cash vs transfer, shifts, hours, dishes and the day's placed orders", () => {
  const paid = [
    order("a", "08:15"),
    order("b", "09:00", { payment_method: "bank_transfer", total_vnd: 50000, discount_vnd: 5000 }),
    order("c", "15:30", { fulfillment: "dine_in", payment_method: "pay_at_counter", counter_payment_method: "cash", total_vnd: 200000 }),
    order("d", "16:00", { fulfillment: "dine_in", payment_method: "pay_at_counter", counter_payment_method: "bank_transfer", total_vnd: 80000 }),
    order("e", "23:10", { fulfillment: "delivery", payment_method: "cash_on_delivery", total_vnd: 70000, delivery_fee_vnd: 15000 }),
    order("f", "12:00", { fulfillment: "dine_in", payment_method: "pay_at_counter", total_vnd: 30000 }),
    // Paid then cancelled: not counted.
    order("x", "10:00", { status: "cancelled", total_vnd: 999000 }),
  ];
  const report = buildDayReport({
    paid,
    placed: [
      { status: "completed", payment_status: "paid", total_vnd: 100000 },
      { status: "cancelled", payment_status: "unpaid", total_vnd: 40000 },
      { status: "preparing", payment_status: "unpaid", total_vnd: 60000 },
    ],
    items: [
      { order_id: "a", product_name_snapshot: "Cơm gà", quantity: 2, unit_price_snapshot_vnd: 50000 },
      { order_id: "c", product_name_snapshot: "Cơm gà", quantity: 1, unit_price_snapshot_vnd: 50000 },
      { order_id: "c", product_name_snapshot: "Trà đá", quantity: 5, unit_price_snapshot_vnd: 5000 },
      { order_id: "x", product_name_snapshot: "Bò bít tết", quantity: 9, unit_price_snapshot_vnd: 111000 },
    ],
    shifts,
  });
  assert.deepEqual(report.total, { orders: 6, amount: 530000 });
  assert.equal(report.average, 88333);
  assert.equal(report.discount, 5000);
  assert.equal(report.deliveryFees, 15000);
  assert.deepEqual(report.groups, { cash: { orders: 3, amount: 370000 }, transfer: { orders: 2, amount: 130000 }, unknown: { orders: 1, amount: 30000 } });
  assert.equal(report.methods.find((method) => method.key === "counter_cash").amount, 200000);
  assert.equal(report.methods.find((method) => method.key === "counter_unknown").orders, 1);
  // Morning: a, b, f; afternoon: c, d; 23:10 is outside every shift.
  assert.deepEqual(report.shifts.map((shift) => [shift.name, shift.orders, shift.amount, shift.cash, shift.transfer, shift.unknown]), [
    ["Ca sáng", 3, 180000, 100000, 50000, 30000],
    ["Ca chiều", 2, 280000, 200000, 80000, 0],
    ["Ngoài các ca", 1, 70000, 70000, 0, 0],
  ]);
  assert.equal(report.hours[8].amount, 100000);
  assert.equal(report.hours[23].orders, 1);
  assert.deepEqual(report.dishes.map((dish) => [dish.name, dish.quantity, dish.amount]), [["Cơm gà", 3, 150000], ["Trà đá", 5, 25000]]);
  assert.deepEqual(report.placed, { total: 3, completed: 1, cancelled: 1, cancelledAmount: 40000, unpaid: 1, unpaidAmount: 60000 });
  assert.deepEqual(report.orders.map((entry) => entry.id), ["a", "b", "f", "c", "d", "e"]);
  assert.equal(report.fulfillment[0].key, "dine_in");
});

test("buildDayReport without shifts or orders", () => {
  const report = buildDayReport({ paid: [], placed: [], items: [], shifts: [] });
  assert.deepEqual(report.total, { orders: 0, amount: 0 });
  assert.equal(report.average, 0);
  assert.deepEqual(report.shifts, []);
});

test("a table already named Bàn is not called Bàn twice", () => {
  assert.deepEqual(["Bàn 1", "bàn 2", "VIP 2", "Bànnana"].map(tableLabel), ["Bàn 1", "bàn 2", "Bàn VIP 2", "Bàn Bànnana"]);
});
