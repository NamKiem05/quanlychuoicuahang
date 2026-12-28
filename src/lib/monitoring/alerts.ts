import "server-only";
import { applicationMailer } from "@/lib/email/smtp";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;
type ClaimedIncident = {
  id: string; created_at: string; observed: number | null; status: string; attempt: number;
  rule_name: string; metric: string; comparison: string; threshold: number; window_minutes: number; severity: string;
};

export const metricLabels: Record<string, { label: string; unit: string }> = {
  api_error_rate: { label: "Tỷ lệ lỗi máy chủ API (5xx)", unit: "%" },
  api_latency: { label: "Thời gian phản hồi API trung bình", unit: " ms" },
  database_latency: { label: "Thời gian phản hồi cơ sở dữ liệu trung bình", unit: " ms" },
  service_failures: { label: "Số lần kiểm tra dịch vụ thất bại", unit: "" },
  job_failures: { label: "Số tác vụ nền thất bại", unit: "" },
  auth_rejections: { label: "Số yêu cầu bị từ chối đăng nhập", unit: "" },
};
export const severityLabels: Record<string, string> = { low: "Thấp", medium: "Trung bình", high: "Cao", critical: "Nghiêm trọng" };
const vnTime = (value: string) => new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function alertsUrl() {
  try {
    const origin = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "").origin;
    return origin.startsWith("http") ? `${origin}/admin/monitoring/alerts` : null;
  } catch {
    return null;
  }
}

function message(incident: ClaimedIncident) {
  const metric = metricLabels[incident.metric] ?? { label: incident.metric, unit: "" };
  const observed = incident.observed == null ? "không đo được" : `${Math.round(Number(incident.observed) * 10) / 10}${metric.unit}`;
  const rule = `${incident.comparison === "lt" ? "<" : ">"} ${incident.threshold}${metric.unit} trong ${incident.window_minutes} phút`;
  const severity = severityLabels[incident.severity] ?? incident.severity;
  const link = alertsUrl();
  const lines = [
    `Quy tắc: ${incident.rule_name}`,
    `Mức độ: ${severity}`,
    `${metric.label}: ${observed} (ngưỡng ${rule})`,
    `Phát hiện lúc: ${vnTime(incident.created_at)} (giờ Việt Nam)`,
    link ? `Xem và xử lý: ${link}` : "Xem và xử lý tại Quản trị → Giám sát hệ thống → Cấu hình cảnh báo.",
  ];
  return {
    subject: `[GrowDesk] Cảnh báo ${severity.toLowerCase()}: ${incident.rule_name}`,
    text: `${lines.join("\n")}\n\nEmail tự động từ hệ thống giám sát GrowDesk. Hãy tiếp nhận hoặc đóng sự cố trên trang cảnh báo.`,
    html: `<p>${lines.map((line, index) => index === lines.length - 1 && link
      ? `Xem và xử lý: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a>` : escapeHtml(line)).join("<br>")}</p>`
      + "<p style=\"color:#64748b;font-size:13px\">Email tự động từ hệ thống giám sát GrowDesk. Hãy tiếp nhận hoặc đóng sự cố trên trang cảnh báo.</p>",
  };
}

/**
 * Emails the platform admins about incidents opened by monitor_evaluate() and not sent yet.
 * Claims keep concurrent runs from processing the same incident during the lease.
 * Retry the database acknowledgement separately from SMTP delivery.
 */
export async function dispatchIncidentAlerts(db: AdminClient) {
  const claimed = await db.rpc("monitor_claim_notifications");
  if (claimed.error) return { sent: 0, failed: 0, unconfirmed: 0, error: "claim_failed" };
  const incidents = (claimed.data ?? []) as ClaimedIncident[];
  if (!incidents.length) return { sent: 0, failed: 0, unconfirmed: 0, error: null };

  async function finish(id: string, reason: string | null) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await db.rpc("monitor_finish_notification", { target: id, error_text: reason })
          .abortSignal(AbortSignal.timeout(2_500));
        if (!result.error) return true;
      } catch {
        // Retry the database write without repeating the SMTP call.
      }
    }
    return false;
  }

  async function failBatch(reason: string, error: string) {
    const results = await Promise.all(incidents.map((incident) => finish(incident.id, reason)));
    const unconfirmed = results.filter((saved) => !saved).length;
    return { sent: 0, failed: incidents.length, unconfirmed, error };
  }
  const recipients = await db.rpc("monitor_alert_recipients");
  const emails = ((recipients.data ?? []) as { email: string }[]).map((row) => row.email).filter(Boolean);
  if (recipients.error || !emails.length) {
    return failBatch(recipients.error ? "Không đọc được danh sách quản trị viên" : "Chưa có quản trị viên nền tảng có email", "no_recipients");
  }

  let mailer: Awaited<ReturnType<typeof applicationMailer>>;
  try {
    mailer = await applicationMailer();
  } catch {
    return failBatch("Không khởi tạo được dịch vụ gửi email", "mailer_unavailable");
  }

  let sent = 0;
  let failed = 0;
  let unconfirmed = 0;
  for (const incident of incidents) {
    const content = message(incident);
    let reason: string | null = null;
    try {
      // Admins in Bcc: one email per incident, addresses not shown to each other.
      await mailer.transporter.sendMail({
        from: mailer.from, to: mailer.from, bcc: emails,
        messageId: `<monitor-incident-${incident.id}@${mailer.from.address.split("@").at(-1)}>`,
        ...content,
      });
    } catch {
      failed += 1;
      reason = `Dịch vụ email báo lỗi khi gửi (lần ${incident.attempt})`;
    }
    const saved = await finish(incident.id, reason);
    if (!saved) unconfirmed += 1;
    else if (reason === null) sent += 1;
  }
  return { sent, failed, unconfirmed, error: unconfirmed ? "notification_status_unconfirmed" : null };
}
