/**
 * What the loading frame of each menu page looks like (components/ui/route-skeleton.tsx): the page's own
 * title and a rough outline of its content, so a click in the menu shows the page being opened at once.
 * A path that is not listed (a detail page, for example) gets a plain frame without a title.
 */
export type SkeletonBody = "table" | "cards" | "form" | "board" | "menu";
export type RouteSkeletonSpec = { title?: string; tabs?: boolean; stats?: 2 | 3 | 4; body: SkeletonBody };

const table = (title: string, more: Partial<RouteSkeletonSpec> = {}): RouteSkeletonSpec => ({ title, body: "table", ...more });
const cards = (title: string, more: Partial<RouteSkeletonSpec> = {}): RouteSkeletonSpec => ({ title, body: "cards", ...more });
const form = (title: string, more: Partial<RouteSkeletonSpec> = {}): RouteSkeletonSpec => ({ title, body: "form", ...more });
const board = (title: string, more: Partial<RouteSkeletonSpec> = {}): RouteSkeletonSpec => ({ title, body: "board", ...more });

const specs: Record<string, RouteSkeletonSpec> = {
  // Store management
  "/dashboard": { stats: 4, body: "cards" },
  "/dashboard/online-orders": board("Đơn hàng Online", { stats: 4 }),
  "/dashboard/take-order": { title: "Gọi món", body: "menu" },
  "/dashboard/table-orders": board("Đơn tại bàn", { stats: 3 }),
  "/dashboard/kitchen": board("Màn hình bếp", { stats: 3 }),
  "/dashboard/orders": table("Lịch sử đơn hàng", { stats: 4 }),
  "/dashboard/refunds": table("Hoàn tiền", { tabs: true, stats: 2 }),
  "/dashboard/menu": table("Quản lý thực đơn", { stats: 4 }),
  "/dashboard/menu/order": form("Sắp xếp thực đơn"),
  "/dashboard/menu/import": table("Quản lý thực đơn", { stats: 4 }),
  "/dashboard/stock": table("Tổng quan kho", { tabs: true, stats: 4 }),
  "/dashboard/stock/ingredients": table("Nguyên liệu", { tabs: true }),
  "/dashboard/stock/receipts": table("Nhập kho", { tabs: true }),
  "/dashboard/stock/issues": table("Xuất kho", { tabs: true }),
  "/dashboard/stock/transfers": table("Điều chuyển kho", { tabs: true }),
  "/dashboard/stock/counts": table("Kiểm kê", { tabs: true }),
  "/dashboard/stock/recipes": table("Công thức món", { tabs: true }),
  "/dashboard/stock/sales": table("Bán hàng trừ kho", { tabs: true, stats: 3 }),
  "/dashboard/stock/suppliers": table("Nhà cung cấp", { tabs: true }),
  "/dashboard/stock/history": table("Lịch sử kho", { tabs: true, stats: 3 }),
  "/dashboard/stock/warehouses": table("Danh sách kho", { tabs: true }),
  "/dashboard/cash-shift": form("Đối soát ca & Đếm tiền"),
  "/dashboard/shift-management": table("Quản lý ca", { stats: 4 }),
  "/dashboard/end-of-day": cards("Báo cáo cuối ngày", { stats: 4 }),
  "/dashboard/finance": cards("Tổng quan tài chính", { tabs: true, stats: 4 }),
  "/dashboard/finance/expenses": table("Chi phí vận hành", { tabs: true }),
  "/dashboard/finance/costs": table("Giá vốn món", { tabs: true }),
  "/dashboard/finance/dishes": table("Lợi nhuận từng món", { tabs: true }),
  "/dashboard/finance/reports": table("Báo cáo tài chính", { tabs: true }),
  "/dashboard/customers": table("Khách hàng", { stats: 4 }),
  "/dashboard/reviews": cards("Đánh giá"),
  "/dashboard/promotions": table("Mã giảm giá", { tabs: true, stats: 4 }),
  "/dashboard/appearance": form("Tùy chỉnh giao diện"),
  "/dashboard/staff": table("Nhân viên & phân quyền", { stats: 3 }),
  "/dashboard/staff-activity": table("Hoạt động nhân viên", { stats: 4 }),
  "/dashboard/change-log": table("Lịch sử thay đổi", { tabs: true }),
  "/dashboard/store": form("Cấu hình cửa hàng"),
  "/dashboard/tables": table("Bàn & mã QR"),
  "/dashboard/payment": form("Thanh toán"),
  "/dashboard/shipping": form("Vận chuyển"),
  "/dashboard/notifications": table("Thông báo", { tabs: true }),
  "/dashboard/tickets": table("Yêu cầu hỗ trợ", { tabs: true }),

  // Platform administration
  "/admin": cards("Tổng quan quản trị", { stats: 4 }),
  "/admin/reports": cards("Báo cáo kinh doanh", { stats: 4 }),
  "/admin/stores": table("Cửa hàng"),
  "/admin/store-health": table("Sức khỏe cửa hàng"),
  "/admin/accounts": table("Tài khoản", { stats: 4 }),
  "/admin/admins": table("Quản lý nhân viên", { stats: 4 }),
  "/admin/orders": table("Đơn hàng"),
  "/admin/reviews": table("Đánh giá của khách"),
  "/admin/business-categories": table("Danh mục ngành hàng"),
  "/admin/plan-payments": table("Thanh toán gói"),
  "/admin/subscriptions": table("Đăng ký dịch vụ"),
  "/admin/plans": cards("Gói dịch vụ"),
  "/admin/finance": cards("Tổng quan tài chính", { stats: 4 }),
  "/admin/finance/expenses": table("Chi phí vận hành"),
  "/admin/finance/reports": table("Báo cáo thu chi"),
  "/admin/tickets": table("Yêu cầu hỗ trợ", { tabs: true }),
  "/admin/notifications": table("Thông báo"),
  "/admin/feedback": table("Đánh giá phần mềm"),
  "/admin/content/mobile-home": table("Trang chủ app khách hàng", { stats: 4 }),
  "/admin/content/seasonal-themes": table("Chủ đề theo mùa", { stats: 2 }),
  "/admin/content/banner": form("Dải thông báo trang chủ"),
  "/admin/content/faq": table("Câu hỏi thường gặp"),
  "/admin/legal": table("Pháp lý và chính sách", { tabs: true, stats: 4 }),
  "/admin/legal/terms-of-service": cards("Điều khoản dịch vụ", { tabs: true, stats: 3 }),
  "/admin/legal/privacy-policy": cards("Chính sách bảo mật", { tabs: true, stats: 3 }),
  "/admin/legal/payment-policy": cards("Chính sách thanh toán", { tabs: true, stats: 3 }),
  "/admin/legal/cookie-policy": cards("Chính sách cookie", { tabs: true, stats: 3 }),
  "/admin/legal/operating-rules": cards("Quy chế hoạt động", { tabs: true, stats: 3 }),
  "/admin/legal/dispute-resolution": cards("Chính sách giải quyết tranh chấp", { tabs: true, stats: 3 }),
  "/admin/legal/theme-license": cards("Giấy phép sử dụng giao diện", { tabs: true, stats: 3 }),
  "/admin/legal/chap-thuan": table("Lịch sử chấp thuận", { tabs: true }),
  "/admin/roles": table("Vai trò và phân quyền"),
  "/admin/security": cards("Bảo mật", { stats: 4 }),
  "/admin/security/alerts": table("Trung tâm cảnh báo", { stats: 2 }),
  "/admin/security/detection": cards("Phát hiện tấn công", { tabs: true, stats: 4 }),
  "/admin/security/sessions": table("Phiên đăng nhập"),
  "/admin/security/login-log": table("Nhật ký đăng nhập", { stats: 2 }),
  "/admin/security/data-log": table("Nhật ký thay đổi dữ liệu"),
  "/admin/security/staff-activity": table("Nhật ký thao tác nhân viên", { stats: 4 }),
  "/admin/monitoring": cards("Tổng quan giám sát", { stats: 4 }),
  "/admin/monitoring/infrastructure": cards("Hạ tầng", { stats: 4 }),
  "/admin/monitoring/database": cards("Cơ sở dữ liệu", { stats: 4 }),
  "/admin/monitoring/api": cards("Yêu cầu API", { stats: 4 }),
  "/admin/monitoring/services": table("Dịch vụ kết nối"),
  "/admin/monitoring/errors": table("Lỗi hệ thống"),
  "/admin/monitoring/jobs": table("Tác vụ nền", { stats: 4 }),
  "/admin/monitoring/security": cards("Từ chối truy cập", { stats: 4 }),
  "/admin/monitoring/platform": cards("Hoạt động nền tảng", { stats: 4 }),
  "/admin/monitoring/alerts": table("Cấu hình cảnh báo"),
  "/admin/settings": form("Cấu hình hệ thống", { tabs: true }),
  "/admin/backups": table("Sao lưu & khôi phục", { stats: 3 }),
};

const plain: RouteSkeletonSpec = { body: "cards" };

export function routeSkeleton(pathname: string): RouteSkeletonSpec {
  return Object.hasOwn(specs, pathname) ? specs[pathname] : plain;
}
