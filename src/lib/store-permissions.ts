/**
 * Store staff roles and permissions (decided 2026-12-06), as seen by the app. The database is the
 * authority: store_role_permissions() (202612060001, shipper added in 202612060002, inventory.manage
 * in 202612230003) decides, and
 * my_store_access() returns the caller's permissions. The mapping below is only the fallback used
 * before that migration runs (every staff member then keeps the former full staff access).
 * No imports, so the unit tests load this file directly.
 */

export const storePermissions = [
  "orders.process", "orders.kitchen", "orders.handover", "orders.deliver", "payments.collect",
  "menu.manage", "marketing.manage", "reports.view", "store.settings", "inventory.manage",
] as const;
export type StorePermission = (typeof storePermissions)[number];

export const staffRoles = ["manager", "cashier", "waiter", "kitchen", "shipper"] as const;
export type StaffRole = (typeof staffRoles)[number];

export const staffRoleLabels: Record<StaffRole, string> = {
  manager: "Quản lý",
  cashier: "Thu ngân",
  waiter: "Phục vụ",
  kitchen: "Bếp",
  shipper: "Giao hàng",
};

/** What each role can do, in the words shown to the owner when choosing a role. */
export const staffRoleDescriptions: Record<StaffRole, string> = {
  manager: "Mọi việc của cửa hàng trừ việc của chủ: đơn hàng, thu tiền, thực đơn, mã giảm giá, doanh thu, kho nguyên liệu.",
  cashier: "Xử lý đơn, thu tiền bàn, xác nhận chuyển khoản, xem doanh thu. Không sửa thực đơn.",
  waiter: "Xác nhận món khách gọi, báo đã mang ra bàn hoặc đã giao cho tài xế. Không thu tiền.",
  kitchen: "Dùng Màn hình bếp (bắt đầu làm, báo món đã xong) và kho nguyên liệu: nhập, xuất, kiểm kê. Không thấy giá tiền.",
  shipper: "Chỉ thấy đơn giao tận nơi đã làm xong: nhận đi giao, báo giao thành công và thu tiền khi giao.",
};

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (staffRoles as readonly string[]).includes(value);
}

/** Every permission: the owner, and every staff member before the migration (former behaviour). */
export const allStorePermissions: StorePermission[] = [...storePermissions];

/** Keeps only known permission names from the database answer. */
export function parseStorePermissions(value: unknown): StorePermission[] {
  if (!Array.isArray(value)) return [];
  return storePermissions.filter((permission) => value.includes(permission));
}

/**
 * Dashboard pages a staff member may open, by path prefix (longest match wins). A page needs one of
 * the listed permissions; null means every member. Pages not listed are owner-only or open to all
 * as decided by the page itself (staff, staff-activity, end-of-day: owner checks in the page).
 */
const pageRules: { path: string; exact?: boolean; any: StorePermission[] | null }[] = [
  { path: "/dashboard", exact: true, any: ["reports.view"] },
  { path: "/dashboard/menu", any: ["menu.manage"] },
  { path: "/dashboard/brands", any: ["menu.manage"] },
  { path: "/dashboard/inventory", any: ["menu.manage"] },
  // Ingredient stock (202612230003); the database hides money from staff.
  { path: "/dashboard/stock", any: ["inventory.manage"] },
  { path: "/dashboard/online-orders", any: ["orders.process", "orders.deliver"] },
  { path: "/dashboard/table-orders", any: ["orders.process", "orders.handover", "payments.collect"] },
  // Staff take an order for a table or a takeaway (store_create_staff_order, 202612130007).
  { path: "/dashboard/take-order", any: ["orders.process"] },
  { path: "/dashboard/orders", any: ["orders.process", "payments.collect"] },
  // Printing a kitchen ticket (kitchen screen) or the bill handed over with a delivery.
  { path: "/dashboard/orders/", any: ["orders.process", "payments.collect", "orders.kitchen", "orders.deliver"] },
  { path: "/dashboard/kitchen", any: ["orders.kitchen"] },
  // Cash shifts: whoever takes money, at the counter or on delivery (202612060006).
  { path: "/dashboard/cash-shift", any: ["payments.collect", "orders.deliver"] },
  { path: "/dashboard/promotions", any: ["marketing.manage"] },
  { path: "/dashboard/reviews", any: ["marketing.manage"] },
  // Customers: phone numbers and spending, owner and manager (202612060010).
  { path: "/dashboard/customers", any: ["marketing.manage"] },
  { path: "/dashboard/tables", any: ["store.settings"] },
  { path: "/dashboard/store", any: ["store.settings"] },
  { path: "/dashboard/payment", any: ["store.settings"] },
  { path: "/dashboard/shipping", any: ["store.settings"] },
  { path: "/dashboard/appearance", any: ["store.settings"] },
  { path: "/dashboard/domains", any: ["store.settings"] },
  { path: "/dashboard/themes", any: ["store.settings"] },
  { path: "/dashboard/notifications", any: null },
  { path: "/dashboard/tickets", any: null },
  { path: "/dashboard/account", any: null },
];

function matches(rule: (typeof pageRules)[number], path: string) {
  if (rule.exact) return path === rule.path;
  if (rule.path.endsWith("/")) return path.startsWith(rule.path);
  return path === rule.path || path.startsWith(`${rule.path}/`);
}

/** Whether a member with these permissions may open the dashboard page at `path`. */
export function canOpenDashboardPath(permissions: readonly StorePermission[], path: string) {
  const clean = path.split(/[?#]/, 1)[0].replace(/\/+$/, "") || "/";
  const rule = pageRules.filter((candidate) => matches(candidate, clean))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!rule || rule.any === null) return true;
  return rule.any.some((permission) => permissions.includes(permission));
}

/** What the database needs to know about an order to decide who may move it. */
export type OrderForStep = { fulfillment: string; payment_method: string; payment_status: string };

/**
 * Whether a member may move `order` to `status` (same rule as store_update_order_status in SQL).
 * Completing an unpaid cash order records the money, so it needs payments.collect, except a
 * delivery: whoever delivers (orders.deliver) collects the cash on delivery.
 */
export function canMoveOrder(permissions: readonly StorePermission[], status: string, order: OrderForStep) {
  const has = (permission: StorePermission) => permissions.includes(permission);
  if (status === "preparing" || status === "ready") return has("orders.kitchen");
  if (status === "out_for_delivery") return has("orders.handover") || has("orders.deliver");
  if (status === "completed" && order.fulfillment === "delivery") return has("orders.deliver");
  if (status === "completed") {
    const unpaidCash = ["cash_on_pickup", "cash_on_delivery"].includes(order.payment_method) && order.payment_status !== "paid";
    return has("orders.handover") && (!unpaidCash || has("payments.collect"));
  }
  return has("orders.process");
}

/** Members who only deliver: their board shows delivery orders ready to leave or on the way. */
export function deliversOnly(permissions: readonly StorePermission[]) {
  return permissions.includes("orders.deliver") && !permissions.includes("orders.process");
}

/** Where a member lands when the requested page is not for them: their main work page. */
export function dashboardHomeFor(permissions: readonly StorePermission[]) {
  if (permissions.includes("reports.view")) return "/dashboard";
  if (permissions.includes("orders.process")) return "/dashboard/table-orders";
  if (permissions.includes("orders.kitchen")) return "/dashboard/kitchen";
  if (permissions.includes("orders.deliver")) return "/dashboard/online-orders";
  return "/dashboard/account";
}
