import assert from "node:assert/strict";
import { test } from "node:test";
import { actionOf, buildStaffActivity, ordersOfDay } from "../src/lib/staff-activity.ts";

const lan = "user-lan", minh = "user-minh", gone = "user-gone";
const members = [
  { id: lan, name: "Lan", role: "Thu ngân" },
  { id: minh, name: "Minh", role: "Bếp" },
];
const orders = [
  { id: "o1", public_code: "MO-1", total_vnd: 45000, fulfillment: "delivery", table_name_snapshot: null },
  { id: "o2", public_code: "TB-2", total_vnd: 120000, fulfillment: "dine_in", table_name_snapshot: "Bàn 3" },
];
let id = 0;
const event = (order_id, event_type, new_value, actor_id, minute) =>
  ({ id: ++id, order_id, event_type, old_value: null, new_value, actor_id, created_at: `2026-12-06T03:${String(minute).padStart(2, "0")}:00.000Z` });

test("only staff work counts: no actor, a guest asking to cancel and unknown statuses are left out", () => {
  assert.equal(actionOf({ event_type: "payment", new_value: "paid", actor_id: null }), null);
  assert.equal(actionOf({ event_type: "cancellation", new_value: "pending", actor_id: lan }), null);
  assert.equal(actionOf({ event_type: "status", new_value: "pending", actor_id: lan }), null);
  assert.equal(actionOf({ event_type: "cancellation", new_value: "approved", actor_id: lan }), "cancellation_approved");
  assert.equal(actionOf({ event_type: "payment", new_value: "paid", actor_id: lan }), "paid");
  assert.equal(actionOf({ event_type: "refund", new_value: "45000", actor_id: lan }), "refund");
});

test("each member gets their counts, distinct orders and the money they collected", () => {
  const { people } = buildStaffActivity({
    members, orders, events: [
      event("o1", "status", "confirmed", lan, 1),
      event("o1", "status", "preparing", minh, 2),
      event("o1", "status", "ready", minh, 3),
      event("o2", "status", "ready", minh, 4),
      event("o1", "status", "completed", lan, 5),
      event("o1", "payment", "paid", lan, 5),
      event("o2", "payment", "paid", lan, 6),
      event("o2", "payment", "paid", null, 7),
    ],
  });
  const byId = Object.fromEntries(people.map((person) => [person.id, person]));
  assert.equal(byId[lan].actions, 4);
  assert.equal(byId[lan].orders, 2);
  assert.equal(byId[lan].confirmed, 1);
  assert.equal(byId[lan].completed, 1);
  assert.deepEqual(byId[lan].collected, { count: 2, amount: 165000 });
  assert.equal(byId[minh].cooked, 2);
  assert.equal(byId[minh].orders, 2);
  assert.deepEqual(byId[minh].collected, { count: 0, amount: 0 });
  assert.equal(byId[lan].lastAt, "2026-12-06T03:06:00.000Z");
});

test("refusals and refunds are counted; a former member keeps their actions", () => {
  const { people } = buildStaffActivity({
    members, orders, events: [
      event("o1", "status", "rejected", gone, 1),
      event("o2", "cancellation", "approved", lan, 2),
      event("o2", "refund", "120000", lan, 3),
    ],
  });
  const former = people.find((person) => person.id === gone);
  assert.equal(former.former, true);
  assert.equal(former.name, "Người đã rời quán");
  assert.equal(former.refused, 1);
  const cashier = people.find((person) => person.id === lan);
  assert.equal(cashier.refused, 1);
  assert.deepEqual(cashier.refunded, { count: 1, amount: 120000 });
});

test("the timeline is newest first, with order code, place and money", () => {
  const { entries, people } = buildStaffActivity({
    members, orders, events: [
      event("o2", "status", "confirmed", lan, 1),
      event("o2", "payment", "paid", lan, 9),
      event("missing", "status", "completed", minh, 5),
    ],
  });
  assert.deepEqual(entries.map((entry) => entry.kind), ["paid", "completed", "confirmed"]);
  assert.equal(entries[0].code, "TB-2");
  assert.equal(entries[0].place, "Bàn 3");
  assert.equal(entries[0].amount, 120000);
  assert.equal(entries[1].code, null);
  assert.equal(entries[2].amount, null);
  assert.equal(people[0].id, lan); // most active first
});

test("store totals count an order once, even when several members handled it", () => {
  const { totals } = buildStaffActivity({
    members, orders, events: [
      event("o1", "status", "confirmed", lan, 1),
      event("o1", "status", "ready", minh, 2),
      event("o2", "payment", "paid", lan, 3),
    ],
  });
  assert.deepEqual(totals, { actions: 3, orders: 2, collected: { count: 1, amount: 120000 }, people: 2 });
});

test("actions are grouped by order: last touched first, steps oldest first, split when the person changes", () => {
  const { entries } = buildStaffActivity({
    members, orders, events: [
      event("o1", "status", "confirmed", lan, 1),
      event("o2", "payment", "paid", lan, 2),
      event("o1", "status", "preparing", lan, 3),
      event("o1", "status", "ready", minh, 4),
      event("o1", "payment", "paid", lan, 5),
      event("o1", "refund", "5000", lan, 6),
    ],
  });
  const grouped = ordersOfDay(entries);
  assert.deepEqual(grouped.map((order) => [order.code, order.place, order.collected, order.refunded]), [["MO-1", "Giao hàng", 45000, 5000], ["TB-2", "Bàn 3", 120000, 0]]);
  assert.deepEqual(grouped[0].turns.map((turn) => [turn.actorId, turn.steps.map((step) => step.kind)]), [
    [lan, ["confirmed", "preparing"]], [minh, ["ready"]], [lan, ["paid", "refund"]],
  ]);
  assert.deepEqual(ordersOfDay([]), []);
});
