import assert from "node:assert/strict";
import { test } from "node:test";
import { noticeKindForStatus, wantsOrderNotice } from "../src/lib/order-notices.ts";

// Permissions per role, as in store_role_permissions() (202612060002_store_shipper_role.sql).
const roles = {
  owner: ["orders.process", "orders.kitchen", "orders.handover", "orders.deliver", "payments.collect", "menu.manage", "marketing.manage", "reports.view", "store.settings"],
  cashier: ["orders.process", "orders.kitchen", "orders.handover", "orders.deliver", "payments.collect", "reports.view"],
  waiter: ["orders.process", "orders.handover"],
  kitchen: ["orders.kitchen"],
  shipper: ["orders.deliver"],
};
const who = (kind, fulfillment) => Object.keys(roles).filter((role) => wantsOrderNotice(roles[role], kind, fulfillment));

test("only confirmed and ready lead to a status notice", () => {
  assert.equal(noticeKindForStatus("confirmed"), "to_cook");
  assert.equal(noticeKindForStatus("ready"), "ready");
  for (const status of ["pending", "preparing", "completed", "cancelled", null, undefined]) assert.equal(noticeKindForStatus(status), null);
});

test("new orders and cancellation requests go to whoever takes orders", () => {
  assert.deepEqual(who("new_order", "pickup"), ["owner", "cashier", "waiter"]);
  assert.deepEqual(who("cancellation_request", "delivery"), ["owner", "cashier", "waiter"]);
});

test("a guest cancelling an unconfirmed order reaches whoever takes orders", () => {
  assert.deepEqual(who("customer_cancelled", "delivery"), ["owner", "cashier", "waiter"]);
});

test("orders to cook go to the kitchen only (the counter confirmed them itself)", () => {
  assert.deepEqual(who("to_cook", "dine_in"), ["kitchen"]);
});

test("ready dishes go to whoever hands over; a shipper hears of a delivery once chosen for it", () => {
  assert.deepEqual(who("ready", "dine_in"), ["owner", "cashier", "waiter"]);
  assert.deepEqual(who("ready", "pickup"), ["owner", "cashier", "waiter"]);
  assert.deepEqual(who("ready", "delivery"), ["owner", "cashier", "waiter"]);
  // The bell also checks that the order's carrier is this member.
  assert.deepEqual(who("assigned", "delivery"), ["owner", "cashier", "shipper"]);
  assert.deepEqual(who("assigned", "pickup"), []);
  // A carrier turning one down: the owner (and managers) choose someone else.
  assert.deepEqual(who("declined", "delivery"), ["owner"]);
});
