import "server-only";
import { applicationMailer } from "@/lib/email/smtp";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;
type ClaimedIncident = {
  id: string; created_at: string; observed: number | null; status: string; attempt: number;
  rule_name: string; metric: string; comparison: string; threshold: number; window_minutes: number; severity: string;
};

export const metricLabels: Record<string, { label: string; unit: string }> = {
  api_error_rate: { label: "Tỷ lệ lỗi API", unit: "%" },
  api_latency: { label: "Thời gian phản hồi API trung bình", unit: " ms" },
  database_latency: { label: "Thời gian phản hồi database trung bình", unit: " ms" },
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
    text: `${lines.join("\n")}\n\nEmail tự động từ hệ thống giám sát GrowDesk. Sự cố chỉ được gửi một lần; hãy tiếp nhận hoặc đóng nó trên trang cảnh báo.`,
    html: `<p>${lines.map((line, index) => index === lines.length - 1 && link
      ? `Xem và xử lý: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a>` : escapeHtml(line)).join("<br>")}</p>`
      + "<p style=\"color:#64748b;font-size:13px\">Email tự động từ hệ thống giám sát GrowDesk. Sự cố chỉ được gửi một lần; hãy tiếp nhận hoặc đóng nó trên trang cảnh báo.</p>",
  };
}

/**
 * Emails the platform admins about incidents opened by monitor_evaluate() and not sent yet.
 * Each incident is claimed in the database first (lease), so concurrent runs never send it twice;
 * a failed send is retried by a later run (at most 5 attempts). Returns how many were sent.
 */
export async function dispatchIncidentAlerts(db: AdminClient) {
  const claimed = await db.rpc("monitor_claim_notifications");
  if (claimed.error) return { sent: 0, failed: 0, error: "claim_failed" };
  const incidents = (claimed.data ?? []) as ClaimedIncident[];
  if (!incidents.length) return { sent: 0, failed: 0, error: null };

  const finish = (id: string, error: string | null) => db.rpc("monitor_finish_notification", { target: id, error_text: error });
  const recipients = await db.rpc("monitor_alert_recipients");
  const emails = ((recipients.data ?? []) as { email: string }[]).map((row) => row.email).filter(Boolean);
  if (recipients.error || !emails.length) {
    await Promise.all(incidents.map((incident) => finish(incident.id, recipients.error ? "Không đọc được danh sách quản trị viên" : "Chưa có quản trị viên nền tảng có email")));
    return { sent: 0, failed: incidents.length, error: "no_recipients" };
  }

  let mailer: Awaited<ReturnType<typeof applicationMailer>>;
  try {
    mailer = await applicationMailer();
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Chưa cấu hình email";
    await Promise.all(incidents.map((incident) => finish(incident.id, reason)));
    return { sent: 0, failed: incidents.length, error: "mailer_unavailable" };
  }

  let sent = 0;
  for (const incident of incidents) {
    const content = message(incident);
    try {
      // Admins in Bcc: one email per incident, addresses not shown to each other.
      await mailer.transporter.sendMail({ from: mailer.from, to: mailer.from, bcc: emails, ...content });
      await finish(incident.id, null);
      sent += 1;
    } catch (error) {
      await finish(incident.id, `Gửi email thất bại (lần ${incident.attempt}): ${error instanceof Error ? error.message : "lỗi không xác định"}`);
    }
  }
  return { sent, failed: incidents.length - sent, error: null };
}
