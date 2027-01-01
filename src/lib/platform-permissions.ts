// Permissions of platform staff. The role -> permissions table lives in the database
// (platform_role_permissions, migration 202612040004); this file only names the permissions and
// maps admin pages to the permission they need, for menus, page guards and the roles page.

export const platformPermissions = {
  "stores.view": { label: "Xem cửa hàng", detail: "Danh sách và chi tiết cửa hàng" },
  "stores.manage": { label: "Quản lý cửa hàng", detail: "Duyệt, tạm dừng, khóa, sửa thông tin và mô-đun (không xóa)" },
  "accounts.view": { label: "Xem tài khoản", detail: "Danh sách và hồ sơ tài khoản" },
  "accounts.manage": { label: "Quản lý tài khoản", detail: "Tạo, sửa hồ sơ, khóa và mở khóa tài khoản" },
  "billing.view": { label: "Xem gói và thanh toán", detail: "Gói dịch vụ, đăng ký, thanh toán gói, hóa đơn" },
  "billing.manage": { label: "Xử lý tiền", detail: "Kích hoạt, hoàn tiền, tặng thời gian, xuất và hủy hóa đơn" },
  "plans.manage": { label: "Sửa danh mục gói", detail: "Tạo và sửa gói dịch vụ, giá, giới hạn" },
  "orders.view": { label: "Xem đơn hàng", detail: "Đơn hàng của mọi cửa hàng" },
  "reports.view": { label: "Báo cáo", detail: "Báo cáo kinh doanh và doanh thu" },
  "finance.view": { label: "Xem tài chính", detail: "Doanh thu, chi phí và lợi nhuận của nền tảng" },
  "finance.manage": { label: "Ghi chi phí", detail: "Thêm, sửa, hủy khoản chi của nền tảng" },
  "support.manage": { label: "Hỗ trợ khách hàng", detail: "Ticket: xem, trả lời, phân loại, phân công" },
  "chat.manage": { label: "Live Chat", detail: "Trò chuyện trực tiếp với cửa hàng" },
  "content.manage": { label: "Nội dung", detail: "Thông báo, FAQ và dải thông báo trang chủ, trang chủ app khách hàng, pháp lý, danh mục ngành hàng, giao diện, đánh giá" },
  "monitoring.view": { label: "Giám sát hệ thống", detail: "Hạ tầng, database, API, dịch vụ, lỗi, tác vụ nền" },
  "system.manage": { label: "Cấu hình hệ thống", detail: "Cấu hình, bảo mật, sao lưu, tên miền, vận chuyển" },
} as const;

export type PlatformPermission = keyof typeof platformPermissions;
/** What my_platform_permissions() returns for a full platform admin. */
export const fullAccess = "*";

export function hasPermission(granted: readonly string[], permission: PlatformPermission | "admin") {
  return granted.includes(fullAccess) || (permission !== "admin" && granted.includes(permission));
}

/**
 * Permission needed by each admin page, longest prefix first. "admin" means full admins only
 * (overview, staff management, security/platform/alerts monitoring...).
 */
const pageRules: [prefix: string, permission: PlatformPermission | "admin"][] = [
  ["/admin/stores/", "stores.view"], ["/admin/stores", "stores.view"],
  ["/admin/store-health", "stores.view"],
  ["/admin/accounts", "accounts.view"],
  ["/admin/plans", "billing.view"], ["/admin/subscriptions", "billing.view"], ["/admin/plan-payments", "billing.view"], ["/admin/invoices", "billing.view"],
  ["/admin/orders", "orders.view"],
  ["/admin/reports", "reports.view"],
  ["/admin/finance", "finance.view"],
  ["/admin/tickets", "support.manage"], ["/admin/feedback", "support.manage"],
  ["/admin/messages", "chat.manage"],
  ["/admin/notifications", "content.manage"], ["/admin/content", "content.manage"], ["/admin/legal", "content.manage"], ["/admin/business-categories", "content.manage"], ["/admin/themes", "content.manage"], ["/admin/reviews", "content.manage"],
  ["/admin/monitoring/security", "admin"], ["/admin/monitoring/platform", "admin"], ["/admin/monitoring/alerts", "admin"],
  ["/admin/monitoring", "monitoring.view"], ["/admin/monitoring-setup", "system.manage"],
  ["/admin/settings", "system.manage"], ["/admin/security", "system.manage"], ["/admin/backups", "system.manage"], ["/admin/domains", "system.manage"], ["/admin/shipping", "system.manage"],
  ["/admin/admins", "admin"], ["/admin/roles", "admin"],
];

export function permissionForPath(path: string): PlatformPermission | "admin" {
  if (path === "/admin") return "admin";
  const rule = pageRules.find(([prefix]) => path === prefix || path.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`));
  return rule ? rule[1] : "admin";
}

export function canOpen(granted: readonly string[], path: string) {
  return hasPermission(granted, permissionForPath(path));
}

/** Where a staff member lands: the first admin page their role opens. */
export function homeFor(granted: readonly string[]) {
  if (granted.includes(fullAccess)) return "/admin";
  const order = ["/admin/tickets", "/admin/messages", "/admin/plan-payments", "/admin/stores", "/admin/orders", "/admin/notifications", "/admin/monitoring/infrastructure", "/admin/settings", "/admin/accounts", "/admin/reports"];
  return order.find((path) => canOpen(granted, path)) ?? null;
}
