/** Vietnamese labels for the admin activity log (migration 202612140011). */

export const activityGroups = {
  "": "Tất cả",
  store: "Cửa hàng",
  account: "Tài khoản",
  staff: "Nhân viên nền tảng",
  plan: "Gói dịch vụ",
  payment: "Thanh toán gói",
  invoice: "Hóa đơn",
  finance: "Tài chính",
  review: "Đánh giá",
  content: "Nội dung",
  notification: "Thông báo",
  setting: "Cấu hình",
  security: "Bảo mật",
  legal: "Pháp lý",
  monitoring: "Giám sát",
  category: "Ngành hàng",
  backup: "Sao lưu",
  domain: "Tên miền",
} as const;
export type ActivityGroup = keyof typeof activityGroups;

const actionLabels: Record<string, string> = {
  "store.status": "Đổi trạng thái cửa hàng",
  "store.update": "Sửa thông tin cửa hàng",
  "store.app_hide": "Ẩn cửa hàng khỏi app",
  "store.app_release": "Bỏ ẩn cửa hàng trên app",
  "store.delete": "Xóa cửa hàng",
  "store.care_note": "Ghi chú chăm sóc cửa hàng",
  "store.category": "Đổi ngành hàng của cửa hàng",
  "store.module": "Bật/tắt module cửa hàng",
  "store.module_reset": "Đưa module về theo ngành hàng",
  "account.create": "Tạo tài khoản",
  "account.update": "Sửa hồ sơ tài khoản",
  "account.lock": "Khóa tài khoản",
  "account.unlock": "Mở khóa tài khoản",
  "account.remove_two_factor": "Gỡ xác thực hai lớp",
  "account.change_email": "Đổi email đăng nhập",
  "staff.grant_admin": "Cấp quyền quản trị",
  "staff.revoke_admin": "Thu hồi quyền quản trị",
  "staff.role": "Đổi vai trò nhân viên nền tảng",
  "staff.update": "Sửa hồ sơ nhân viên nền tảng",
  "staff.invite": "Mời nhân viên nền tảng",
  "staff.invite_resend": "Gửi lại lời mời",
  "staff.invite_revoke": "Hủy lời mời",
  "plan.create": "Tạo gói",
  "plan.update": "Sửa gói",
  "plan.publish": "Mở bán gói",
  "plan.retire": "Ngừng bán gói",
  "plan.draft": "Đưa gói về bản nháp",
  "plan.delete": "Xóa gói",
  "plan.grant_time": "Tặng thời gian sử dụng",
  "payment.activate": "Kích hoạt thanh toán gói",
  "payment.refund": "Ghi nhận đã hoàn tiền",
  "payment.dismiss": "Đánh dấu không cần xử lý",
  "invoice.create": "Lập hóa đơn",
  "invoice.cancel": "Hủy hóa đơn",
  "invoice.record_transfer": "Ghi nhận chuyển khoản hóa đơn",
  "finance.expense_create": "Thêm khoản chi",
  "finance.expense_update": "Sửa khoản chi",
  "finance.expense_void": "Hủy khoản chi",
  "finance.recurring_skip": "Bỏ qua khoản chi hằng tháng",
  "finance.recurring_stop": "Ngừng lặp khoản chi",
  "review.hide": "Ẩn đánh giá",
  "review.keep": "Giữ đánh giá bị báo cáo",
  "review.show": "Hiện lại đánh giá",
  "content.faq_create": "Thêm câu hỏi thường gặp",
  "content.faq_update": "Sửa câu hỏi thường gặp",
  "content.faq_move": "Đổi thứ tự câu hỏi",
  "content.faq_delete": "Xóa câu hỏi thường gặp",
  "content.banner": "Sửa thanh thông báo trang chủ",
  "content.mobile_home_create": "Thêm mục trang chủ app",
  "content.mobile_home_update": "Sửa mục trang chủ app",
  "content.mobile_home_toggle": "Bật/tắt mục trang chủ app",
  "content.mobile_home_publish": "Xuất bản mục trang chủ app",
  "content.mobile_home_draft": "Chuyển mục trang chủ app về nháp",
  "content.mobile_home_move": "Đổi thứ tự mục trang chủ app",
  "content.mobile_home_duplicate": "Nhân bản mục trang chủ app",
  "content.mobile_home_delete": "Xóa mục trang chủ app",
  "content.mobile_home_item_add": "Thêm nội dung vào mục trang chủ app",
  "content.mobile_home_item_update": "Sửa nội dung mục trang chủ app",
  "content.mobile_home_item_toggle": "Ẩn/hiện nội dung mục trang chủ app",
  "content.mobile_home_item_move": "Đổi thứ tự nội dung mục trang chủ app",
  "content.mobile_home_item_delete": "Gỡ nội dung khỏi mục trang chủ app",
  "content.mobile_home_ranking": "Sửa trọng số xếp hạng trang chủ app",
  "content.seasonal_theme_create": "Tạo chủ đề theo mùa",
  "content.seasonal_theme_update": "Sửa chủ đề theo mùa",
  "content.seasonal_theme_publish": "Xuất bản chủ đề theo mùa",
  "content.seasonal_theme_pause": "Tạm dừng chủ đề theo mùa",
  "content.seasonal_theme_resume": "Cho chạy tiếp chủ đề theo mùa",
  "content.seasonal_theme_activate": "Kích hoạt chủ đề theo mùa",
  "content.seasonal_theme_deactivate": "Tắt chủ đề theo mùa",
  "content.seasonal_theme_duplicate": "Nhân bản chủ đề theo mùa",
  "content.seasonal_theme_delete": "Xóa chủ đề theo mùa",
  "content.seasonal_theme_restore": "Khôi phục phiên bản chủ đề theo mùa",
  "content.mobile_home_reorder": "Sắp xếp lại các mục trang chủ app",
  "content.mobile_home_release": "Xuất bản trang chủ app",
  "content.mobile_home_restore": "Khôi phục phiên bản trang chủ app vào bản nháp",
  "notification.send": "Gửi thông báo",
  "setting.general": "Sửa cấu hình chung",
  "setting.payment": "Sửa cấu hình thanh toán",
  "setting.email": "Sửa cấu hình email",
  "setting.storage": "Sửa cấu hình lưu trữ",
  "setting.security": "Sửa chính sách mật khẩu",
  "setting.operations": "Sửa cấu hình vận hành",
  "setting.notifications": "Sửa thông báo mẫu",
  "security.end_session": "Đăng xuất một phiên",
  "security.alert": "Xử lý cảnh báo an ninh",
  "legal.discard_draft": "Bỏ bản nháp pháp lý",
  "legal.restore": "Khôi phục phiên bản pháp lý",
  "legal.publish": "Công bố tài liệu pháp lý",
  "legal.notify": "Thông báo thay đổi pháp lý",
  "legal.update": "Sửa thông tin tài liệu pháp lý",
  "monitoring.grant_read": "Cấp quyền xem giám sát",
  "monitoring.revoke_read": "Thu hồi quyền xem giám sát",
  "monitoring.rule_create": "Thêm quy tắc cảnh báo",
  "monitoring.rule_update": "Sửa quy tắc cảnh báo",
  "monitoring.rule_toggle": "Bật/tắt quy tắc cảnh báo",
  "monitoring.job_review": "Xác nhận tác vụ lỗi",
  "monitoring.incident": "Cập nhật sự cố",
  "monitoring.error_triage": "Xử lý lỗi hệ thống",
  "category.create": "Thêm ngành hàng",
  "category.update": "Sửa ngành hàng",
  "category.delete": "Xóa ngành hàng",
  "category.module": "Bật/tắt module theo ngành hàng",
  "backup.record": "Ghi nhận sao lưu",
  "backup.restore": "Ghi nhận khôi phục",
  "domain.remove": "Gỡ tên miền",
  "domain.verify": "Xác minh tên miền",
};

export function actionLabel(action: string) {
  return actionLabels[action] ?? action;
}

export function actionTone(action: string) {
  if (/\.(delete|lock|revoke_admin|remove_two_factor|cancel|hide|app_hide|end_session|invite_revoke|refund)$/.test(action)) return "is-critical";
  if (/\.(change_email|grant_admin|role|status|payment|email|security|grant_time|activate|publish)$/.test(action)) return "is-warning";
  return "is-current";
}

const detailNames: Record<string, string> = {
  to: "Thành", from: "Từ", fields: "Trường", plan: "Gói", days: "Số ngày", reason: "Lý do", note: "Ghi chú",
  amount_vnd: "Số tiền", reference: "Mã giao dịch", kind: "Nguồn", payment: "Thanh toán", direction: "Hướng",
  enabled: "Bật", audience: "Gửi tới", category: "Loại", sepay: "Chuyển khoản", vnpay: "VNPay", host: "Máy chủ",
  port: "Cổng", sender: "Địa chỉ gửi", password_changed: "Đổi mật khẩu SMTP", min_length: "Độ dài tối thiểu",
  maintenance: "Bảo trì", scope: "Phạm vi", result: "Kết quả", target: "Nơi khôi phục", version: "Phiên bản",
  version_number: "Phiên bản", level: "Mức độ", reacceptance: "Chấp thuận lại", notified: "Đã thông báo",
  summary: "Ghi chú thay đổi", status: "Trạng thái", requires_acceptance: "Cần chấp thuận", module: "Module",
  metric: "Chỉ số", threshold: "Ngưỡng", role: "Vai trò", price_vnd: "Giá", billing_months: "Số tháng",
};

const valueNames: Record<string, string> = {
  active: "Đang hoạt động", paused: "Tạm dừng", suspended: "Đã khóa", draft: "Chờ duyệt", archived: "Lưu trữ",
  acknowledged: "Đã ghi nhận", resolved: "Đã xử lý", investigating: "Đang xem", ignored: "Bỏ qua", new: "Mới", seen: "Đã xem",
  success: "Thành công", failed: "Thất bại", up: "Lên", down: "Xuống", all: "Tất cả cửa hàng", store: "Một cửa hàng", plan: "Theo gói",
  minor: "Nhỏ", major: "Quan trọng", payment: "Thanh toán", sepay: "Chuyển khoản", vnpay: "VNPay",
};

/** "Key: value" lines for the detail column. */
export function detailLines(detail: Record<string, unknown> | null) {
  return Object.entries(detail ?? {}).map(([key, value]) => {
    const text = typeof value === "boolean" ? (value ? "Có" : "Không")
      : typeof value === "number" && /vnd$/.test(key) ? `${value.toLocaleString("vi-VN")} ₫`
        : Array.isArray(value) ? value.join(", ")
          : typeof value === "string" && ["to", "status", "result", "direction", "audience", "level", "kind"].includes(key) ? valueNames[value] ?? value : String(value);
    return { label: detailNames[key] ?? key, value: text };
  });
}
