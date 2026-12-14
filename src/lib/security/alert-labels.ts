/** Labels and one-line summaries for public.security_alerts (202612140007), shared by the admin pages and the alert email. */

export type SecurityAlert = {
  id: number;
  created_at: string;
  last_seen_at: string;
  occurrences: number;
  kind: string;
  severity: string;
  title: string;
  detail: Record<string, unknown>;
  status: "new" | "seen" | "resolved";
  handled_at: string | null;
  note: string | null;
  notify_state: "pending" | "sent" | "failed";
};

export const alertKindLabels: Record<string, string> = {
  login_burst_ip: "Đăng nhập sai hàng loạt (IP)",
  login_burst_email: "Đăng nhập sai vào một tài khoản",
  mfa_burst: "Nhập sai mã hai lớp",
  staff_new_ip: "Quản trị đăng nhập từ IP mới",
  bank_account_changed: "Đổi tài khoản ngân hàng",
  admin_role_changed: "Thay đổi quyền quản trị",
};

export const alertSeverityLabels: Record<string, string> = { medium: "Trung bình", high: "Cao", critical: "Nghiêm trọng" };
export const alertStatusLabels: Record<string, string> = { new: "Mới", seen: "Đã xem", resolved: "Đã xử lý" };

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const operations: Record<string, string> = { insert: "thêm", update: "sửa", delete: "xóa" };

/** What happened, in one sentence, from the alert's detail. */
export function alertSummary(alert: Pick<SecurityAlert, "kind" | "detail">) {
  const d = alert.detail ?? {};
  const failures = typeof d.failures_15m === "number" ? d.failures_15m : null;
  switch (alert.kind) {
    case "login_burst_ip":
      return `IP ${text(d.ip) ?? "?"} đăng nhập sai ${failures ?? "nhiều"} lần trong 15 phút${text(d.last_email) ? `, lần gần nhất vào ${d.last_email}` : ""}.`;
    case "login_burst_email":
      return `Tài khoản ${text(d.email) ?? "?"}${d.is_staff ? " (quản trị)" : ""} bị nhập sai mật khẩu ${failures ?? "nhiều"} lần trong 15 phút${text(d.last_ip) ? `, lần gần nhất từ IP ${d.last_ip}` : ""}.`;
    case "mfa_burst":
      return `Tài khoản ${text(d.email) ?? "?"} đã đúng mật khẩu nhưng nhập sai mã hai lớp ${failures ?? "nhiều"} lần trong 15 phút${text(d.last_ip) ? ` (IP ${d.last_ip})` : ""}. Mật khẩu của tài khoản này có thể đã bị lộ.`;
    case "staff_new_ip":
      return `Tài khoản ${text(d.email) ?? "?"} đăng nhập trang quản trị từ IP ${text(d.ip) ?? "?"}, chưa từng dùng trong 90 ngày.`;
    case "bank_account_changed": {
      const store = text(d.store_name) ?? "Một cửa hàng";
      const by = text(d.by_email) ? ` bởi ${d.by_email}` : "";
      const from = text(d.old_account) ? `${text(d.old_bank) ?? ""} ${d.old_account}`.trim() : null;
      const to = text(d.new_account) ? `${text(d.new_bank) ?? ""} ${d.new_account}${text(d.new_name) ? ` (${d.new_name})` : ""}`.trim() : null;
      return `${store}: tài khoản nhận chuyển khoản đã được ${operations[text(d.operation) ?? ""] ?? "thay đổi"}${by}.${from ? ` Trước: ${from}.` : ""}${to ? ` Sau: ${to}.` : ""}`;
    }
    case "admin_role_changed": {
      const who = text(d.email) ?? "một tài khoản";
      const by = text(d.by_email) ? ` bởi ${d.by_email}` : "";
      const role = d.table === "platform_admins" ? "quyền quản trị viên nền tảng" : `vai trò ${text(d.role) ?? "?"}${text(d.old_role) ? ` (trước: ${d.old_role})` : ""}`;
      const op = d.operation === "delete" ? "bị gỡ" : d.operation === "update" ? "được đổi sang" : "được cấp";
      return `${who} ${op} ${role}${by}.`;
    }
    default:
      return "";
  }
}
