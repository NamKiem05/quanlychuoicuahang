/** Labels and value formatting for public.data_change_log (202612140008), used by the admin pages. */

export const changeGroups = {
  "": "Tất cả",
  bank: "Tài khoản ngân hàng",
  menu: "Món và giá",
  store: "Cấu hình quán",
  staff: "Nhân viên",
  promotions: "Mã khuyến mãi",
  plans: "Gói dịch vụ",
  finance: "Chi phí nền tảng",
  platform: "Cấu hình hệ thống",
} as const;
export type ChangeGroup = keyof typeof changeGroups;

export const tableLabels: Record<string, string> = {
  store_payment_methods: "Tài khoản ngân hàng",
  products: "Món",
  product_options: "Tùy chọn món",
  product_option_groups: "Nhóm tùy chọn",
  stores: "Cửa hàng",
  store_members: "Nhân viên",
  store_staff_invitations: "Lời mời nhân viên",
  store_promotions: "Mã khuyến mãi",
  service_plans: "Gói dịch vụ",
  merchant_plan_payments: "Thanh toán gói",
  platform_expenses: "Khoản chi nền tảng",
  platform_recurring_expenses: "Khoản chi hằng tháng",
  platform_general_settings: "Cấu hình chung",
  platform_email_settings: "Cấu hình email",
  platform_payment_settings: "Cấu hình thanh toán",
};

export const operationLabels: Record<string, string> = { insert: "Thêm", update: "Sửa", delete: "Xóa" };

const columnLabels: Record<string, string> = {
  name: "Tên", price_vnd: "Giá", sale_price_vnd: "Giá khuyến mãi", price_adjustment_vnd: "Giá cộng thêm", status: "Trạng thái",
  description: "Mô tả", image_url: "Ảnh", category_id: "Danh mục", slug: "Đường dẫn",
  bank_code: "Ngân hàng", bank_name: "Tên ngân hàng", account_number: "Số tài khoản", account_name: "Chủ tài khoản", is_enabled: "Đang bật",
  phone: "Số điện thoại", address: "Địa chỉ", logo_url: "Logo", banner_url: "Ảnh bìa", banner_urls: "Ảnh bìa", accepts_orders: "Nhận đơn online", show_in_app: "Hiển thị trên app",
  delivery_enabled: "Giao hàng", delivery_radius_m: "Bán kính giao (m)", delivery_fee_vnd: "Phí giao", order_hours: "Giờ nhận đơn",
  preparation_minutes: "Thời gian chuẩn bị (phút)",
  storefront_style: "Kiểu trang quán", zalo_url: "Zalo", facebook_url: "Facebook", tiktok_url: "TikTok", dine_in_enabled: "Gọi món tại bàn",
  report_shifts: "Ca báo cáo", province_code: "Tỉnh/thành", ward_code: "Phường/xã", brand_color: "Màu thương hiệu",
  latitude: "Vĩ độ", longitude: "Kinh độ", billing_owner_id: "Chủ gói", business_category_id: "Loại hình",
  role: "Vai trò", staff_role: "Vai trò nhân viên", user_id: "Tài khoản", email: "Email", invited_by: "Người mời",
  expires_at: "Hết hạn", responded_at: "Trả lời lúc",
  code: "Mã", discount_type: "Kiểu giảm", discount_value: "Mức giảm", minimum_subtotal_vnd: "Đơn tối thiểu",
  starts_on: "Bắt đầu", ends_on: "Kết thúc", usage_limit: "Giới hạn lượt dùng", is_active: "Đang bật", is_public: "Hiện trên app",
  billing_months: "Số tháng", trial_days: "Ngày dùng thử", features: "Tính năng", highlights: "Điểm nổi bật",
  product_limit: "Giới hạn món", staff_limit: "Giới hạn nhân viên", monthly_order_limit: "Giới hạn đơn/tháng",
  plan: "Gói", amount_vnd: "Số tiền", received_amount_vnd: "Đã nhận", upgrade_amount_vnd: "Tiền nâng cấp", valid_from: "Hiệu lực từ",
  valid_until: "Hiệu lực đến", paid_at: "Thanh toán lúc", cancelled_at: "Hủy lúc", is_trial: "Dùng thử", is_admin_grant: "Admin cấp",
  grant_reason: "Lý do cấp", granted_by: "Người cấp", period_months: "Số tháng", transfer_code: "Mã chuyển khoản",
  selection_mode: "Cách chọn", min_selections: "Chọn tối thiểu", max_selections: "Chọn tối đa", group_id: "Nhóm", product_id: "Món",
  platform_name: "Tên nền tảng", contact_email: "Email liên hệ", support_phone: "SĐT hỗ trợ", favicon_url: "Favicon",
  smtp_host: "Máy chủ SMTP", smtp_port: "Cổng SMTP", smtp_username: "Tài khoản SMTP", password_ciphertext: "Mật khẩu SMTP",
  sender_email: "Email gửi", sender_name: "Tên người gửi", sepay_enabled: "SePay", vnpay_enabled: "VNPay",
  unit_cost_vnd: "Giá vốn", method: "Cách tính giá vốn", title: "Tên khoản chi", category: "Danh mục", spent_on: "Ngày phát sinh",
  note: "Ghi chú", reason: "Lý do", kind: "Loại",
  // Ingredient stock (202612230003).
  active: "Đang dùng", base_unit: "Đơn vị tồn kho", purchase_unit: "Đơn vị mua", purchase_factor: "Hệ số quy đổi",
  reference_price_vnd: "Giá mua tham khảo", min_stock: "Tồn tối thiểu", contact_name: "Người liên hệ", received_on: "Ngày nhập",
  shipping_fee_vnd: "Phí vận chuyển", total_vnd: "Tổng tiền", counted_on: "Ngày kiểm kê", issued_on: "Ngày xuất",
  total_value: "Giá trị xuất", is_default: "Kho mặc định", confirmed_at: "Xác nhận lúc",
  // Recipes (202612240001).
  yield_qty: "Sản lượng mỗi mẻ", yield_unit: "Đơn vị sản lượng", version: "Phiên bản",
  // Stock follows sales (202612240002).
  sales_since: "Tự trừ kho theo đơn từ",
  // Warehouses and transfers (202612240003).
  transferred_on: "Ngày điều chuyển",
  // Platform expenses (202701010004).
  receipt_path: "Hóa đơn", voided_at: "Hủy lúc", voided_by: "Người hủy", void_reason: "Lý do hủy", recurring_id: "Khoản lặp", recurring_month: "Ghi cho tháng",
  day_of_month: "Ngày trong tháng", first_month: "Lặp từ tháng", stopped_at: "Ngừng lặp lúc",
};
export const columnLabel = (column: string) => columnLabels[column] ?? column;

const money = new Intl.NumberFormat("vi-VN");

/** One stored value as short text. */
export function formatChangeValue(column: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number") return column.endsWith("_vnd") ? `${money.format(value)}đ` : money.format(value);
  if (typeof value === "string") {
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (day) return `${day[3]}/${day[2]}/${day[1]}`;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    }
    return value.length > 80 ? `${value.slice(0, 80)}…` : value;
  }
  const text = JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

const hiddenSnapshotColumns = new Set(["id", "store_id"]);

/** The change as label/old/new lines: an update lists the columns that changed, an insert or delete the row's values. */
export function changeLines(operation: string, changes: Record<string, unknown>) {
  return Object.entries(changes ?? {})
    .filter(([column]) => operation === "update" || !hiddenSnapshotColumns.has(column))
    .map(([column, value]) => {
      if (operation === "update" && value && typeof value === "object" && "old" in value && "new" in value) {
        const pair = value as { old: unknown; new: unknown };
        return { label: columnLabel(column), from: formatChangeValue(column, pair.old), to: formatChangeValue(column, pair.new) };
      }
      return { label: columnLabel(column), from: null, to: formatChangeValue(column, value) };
    });
}
