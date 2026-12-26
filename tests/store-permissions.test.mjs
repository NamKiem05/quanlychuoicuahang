import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  allStorePermissions, canMoveOrder, canOpenDashboardPath, dashboardHomeFor, deliveryHeldByOther, deliversOnly, isStaffRole, managesDeliveries, parseStorePermissions,
} from "../src/lib/store-permissions.ts";

// Same lists as store_role_permissions() in its latest definition, 202612230003_inventory_foundation.sql.
const roles = {
  manager: ["orders.process", "orders.kitchen", "orders.handover", "orders.deliver", "payments.collect", "menu.manage", "marketing.manage", "reports.view", "store.settings", "inventory.manage"],
  cashier: ["orders.process", "orders.kitchen", "orders.handover", "orders.deliver", "payments.collect", "reports.view"],
  waiter: ["orders.process", "orders.handover"],
  kitchen: ["orders.kitchen", "inventory.manage"],
  shipper: ["orders.deliver"],
};

test("the roles above are the ones of the migration (SQL and app stay in step)", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202612230003_inventory_foundation.sql", import.meta.url), "utf8");
  const fromSql = Object.fromEntries([...sql.matchAll(/when '(\w+)' then array\[([^\]]*)\]/g)]
    .map(([, role, list]) => [role, [...list.matchAll(/'([\w.]+)'/g)].map((match) => match[1])]));
  for (const [role, permissions] of Object.entries(roles)) assert.deepEqual(fromSql[role], permissions, role);
  assert.deepEqual(fromSql.owner, roles.manager);
});

test("the fallback before the migration keeps the former full staff access", () => {
  assert.deepEqual([...allStorePermissions].sort(), [...roles.manager].sort());
});

test("only known permissions are kept from the database answer", () => {
  assert.deepEqual(parseStorePermissions(["orders.kitchen", "admin.everything", 3]), ["orders.kitchen"]);
  assert.deepEqual(parseStorePermissions(null), []);
  assert.equal(isStaffRole("waiter"), true);
  assert.equal(isStaffRole("owner"), false);
});

test("pages each role can open", () => {
  const pages = ["/dashboard", "/dashboard/menu", "/dashboard/online-orders", "/dashboard/table-orders", "/dashboard/orders",
    "/dashboard/kitchen", "/dashboard/promotions", "/dashboard/store", "/dashboard/tables", "/dashboard/stock", "/dashboard/notifications", "/dashboard/account"];
  const open = (role) => pages.filter((path) => canOpenDashboardPath(roles[role], path));
  assert.deepEqual(open("manager"), pages);
  assert.deepEqual(open("cashier"), ["/dashboard", "/dashboard/online-orders", "/dashboard/table-orders", "/dashboard/orders",
    "/dashboard/kitchen", "/dashboard/notifications", "/dashboard/account"]);
  assert.deepEqual(open("waiter"), ["/dashboard/online-orders", "/dashboard/table-orders", "/dashboard/orders", "/dashboard/notifications", "/dashboard/account"]);
  assert.deepEqual(open("kitchen"), ["/dashboard/kitchen", "/dashboard/stock", "/dashboard/notifications", "/dashboard/account"]);
  assert.deepEqual(open("shipper"), ["/dashboard/online-orders", "/dashboard/notifications", "/dashboard/account"]);
});

test("sub-pages follow their section; the kitchen may print a kitchen ticket", () => {
  assert.equal(canOpenDashboardPath(roles.kitchen, "/dashboard/menu/abc/variants"), false);
  assert.equal(canOpenDashboardPath(roles.kitchen, "/dashboard/orders/abc/document"), true);
  assert.equal(canOpenDashboardPath(roles.kitchen, "/dashboard/orders"), false);
  assert.equal(canOpenDashboardPath(roles.waiter, "/dashboard/kitchen?x=1"), false);
  assert.equal(canOpenDashboardPath(roles.waiter, "/dashboard/table-orders/"), true);
  assert.equal(canOpenDashboardPath(roles.shipper, "/dashboard/orders/abc/document"), true);
});

test("each role lands on its main work page", () => {
  assert.equal(dashboardHomeFor(roles.manager), "/dashboard");
  assert.equal(dashboardHomeFor(roles.cashier), "/dashboard");
  assert.equal(dashboardHomeFor(roles.waiter), "/dashboard/table-orders");
  assert.equal(dashboardHomeFor(roles.kitchen), "/dashboard/kitchen");
  assert.equal(dashboardHomeFor(roles.shipper), "/dashboard/online-orders");
  assert.equal(dashboardHomeFor([]), "/dashboard/account");
});

test("order steps follow the rule of store_update_order_status", () => {
  const cashPickup = { fulfillment: "pickup", payment_method: "cash_on_pickup", payment_status: "unpaid" };
  const paidPickup = { fulfillment: "pickup", payment_method: "bank_transfer", payment_status: "paid" };
  const cod = { fulfillment: "delivery", payment_method: "cash_on_delivery", payment_status: "unpaid" };
  const dineIn = { fulfillment: "dine_in", payment_method: "pay_at_counter", payment_status: "unpaid" };
  const can = (role, status, order) => canMoveOrder(roles[role], status, order);
  for (const status of ["confirmed", "rejected", "cancelled"]) {
    assert.equal(can("waiter", status, cashPickup), true, status);
    assert.equal(can("kitchen", status, cashPickup), false, status);
    assert.equal(can("shipper", status, cod), false, status);
  }
  assert.equal(can("kitchen", "preparing", cod), true);
  assert.equal(can("waiter", "ready", cod), false);
  // Served at the table: paid with the bill later, so the waiter may.
  assert.equal(can("waiter", "completed", dineIn), true);
  // Picked up with cash still to collect: the cashier, not the waiter.
  assert.equal(can("waiter", "completed", cashPickup), false);
  assert.equal(can("cashier", "completed", cashPickup), true);
  assert.equal(can("waiter", "completed", paidPickup), true);
  // Delivery: the waiter hands over to a driver; the shipper delivers and collects.
  assert.equal(can("waiter", "out_for_delivery", cod), true);
  assert.equal(can("shipper", "out_for_delivery", cod), true);
  assert.equal(can("waiter", "completed", cod), false);
  assert.equal(can("shipper", "completed", cod), true);
  assert.equal(can("shipper", "completed", cashPickup), false);
  assert.equal(can("cashier", "completed", cod), true);
});

test("a delivery chosen for a carrier is moved by that carrier alone (202612260007)", () => {
  const taken = { fulfillment: "delivery", payment_method: "cash_on_delivery", payment_status: "unpaid", delivery_assignee_id: "shipper-a" };
  const legacy = { ...taken, delivery_assignee_id: null };
  const actor = (role, userId) => ({ userId, managesDeliveries: managesDeliveries(roles[role]) });
  assert.equal(canMoveOrder(roles.shipper, "completed", taken, actor("shipper", "shipper-a")), true);
  assert.equal(canMoveOrder(roles.shipper, "completed", taken, actor("shipper", "shipper-b")), false);
  assert.equal(canMoveOrder(roles.cashier, "completed", taken, actor("cashier", "cashier-1")), false);
  // Not even the owner or a manager finishes it for the carrier...
  assert.equal(canMoveOrder(roles.manager, "completed", taken, actor("manager", "manager-1")), false);
  assert.equal(canMoveOrder(allStorePermissions, "completed", taken, { userId: "owner-1", managesDeliveries: managesDeliveries(allStorePermissions) }), false);
  // ...unless that carrier no longer delivers (left the store, counter staff with an outside driver).
  const gone = { ...taken, delivery_assignee_delivers: false };
  assert.equal(canMoveOrder(roles.manager, "completed", gone, actor("manager", "manager-1")), true);
  assert.equal(canMoveOrder(roles.shipper, "completed", gone, actor("shipper", "shipper-b")), false);
  // Taken before the assignee existed: any member who delivers, as before.
  assert.equal(canMoveOrder(roles.shipper, "completed", legacy, actor("shipper", "shipper-b")), true);
  // Without an actor the check is the role only (callers that do not know the member).
  assert.equal(canMoveOrder(roles.shipper, "completed", taken), true);
  // Leaving: only with the chosen carrier; an order nobody was chosen for is not a shipper's to take.
  const chosen = { ...taken, delivery_assignee_id: "shipper-a" };
  const open = { ...taken, delivery_assignee_id: null };
  assert.equal(canMoveOrder(roles.shipper, "out_for_delivery", chosen, actor("shipper", "shipper-a")), true);
  assert.equal(canMoveOrder(roles.shipper, "out_for_delivery", chosen, actor("shipper", "shipper-b")), false);
  assert.equal(canMoveOrder(roles.shipper, "out_for_delivery", open, actor("shipper", "shipper-a")), false);
  assert.equal(canMoveOrder(roles.waiter, "out_for_delivery", open, actor("waiter", "waiter-1")), true);
  assert.equal(canMoveOrder(roles.waiter, "out_for_delivery", chosen, actor("waiter", "waiter-1")), false);
  assert.equal(canMoveOrder(roles.manager, "out_for_delivery", chosen, actor("manager", "manager-1")), false);
  assert.equal(canMoveOrder(roles.manager, "out_for_delivery", open, actor("manager", "manager-1")), true);
  // A manager who chose themselves is the carrier.
  assert.equal(canMoveOrder(roles.manager, "out_for_delivery", { ...chosen, delivery_assignee_id: "manager-1" }, actor("manager", "manager-1")), true);
  assert.equal(canMoveOrder(roles.kitchen, "out_for_delivery", open, actor("kitchen", "kitchen-1")), false);
  // Chosen but not answered yet (202612260004): the carrier accepts before leaving or finishing.
  const offered = { ...taken, delivery_assignee_id: "shipper-a", delivery_accepted_at: null };
  assert.equal(canMoveOrder(roles.shipper, "out_for_delivery", offered, actor("shipper", "shipper-a")), false);
  assert.equal(canMoveOrder(roles.shipper, "completed", offered, actor("shipper", "shipper-a")), false);
  assert.equal(canMoveOrder(roles.shipper, "out_for_delivery", { ...offered, delivery_accepted_at: "2026-12-26T10:00:00Z" }, actor("shipper", "shipper-a")), true);
  assert.equal(canMoveOrder(roles.manager, "out_for_delivery", offered, actor("manager", "manager-1")), false);
  assert.equal(deliveryHeldByOther(taken, actor("manager", "manager-1")), true);
  assert.equal(deliveryHeldByOther(taken, actor("shipper", "shipper-a")), false);
  assert.equal(deliveryHeldByOther(gone, actor("manager", "manager-1")), false);
  assert.equal(deliveryHeldByOther({ ...taken, fulfillment: "pickup" }, actor("manager", "manager-1")), false);
  assert.equal(managesDeliveries(roles.manager), true);
  assert.equal(managesDeliveries(roles.cashier), false);
  assert.equal(managesDeliveries(roles.shipper), false);
});

test("only delivery staff get the delivery board", () => {
  assert.equal(deliversOnly(roles.shipper), true);
  assert.equal(deliversOnly(roles.cashier), false);
  assert.equal(deliversOnly(roles.waiter), false);
});
