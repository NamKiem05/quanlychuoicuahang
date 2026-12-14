import "server-only";
import { applicationMailer } from "@/lib/email/smtp";
import type { createAdminClient } from "@/lib/supabase/admin";
import { alertKindLabels, alertSeverityLabels, alertSummary, type SecurityAlert } from "./alert-labels";

type AdminClient = ReturnType<typeof createAdminClient>;

const vnTime = (value: string) => new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function alertsUrl() {
  try {
    const origin = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "").origin;
    return origin.startsWith("http") ? `${origin}/admin/security/alerts` : null;
  } catch {
    return null;
  }
}

function message(alert: SecurityAlert) {
  const severity = alertSeverityLabels[alert.severity] ?? alert.severity;
  const link = alertsUrl();
  const lines = [
    alertSummary(alert) || alert.title,
    `Loại: ${alertKindLabels[alert.kind] ?? alert.kind}`,
    `Mức độ: ${severity}`,
    `Phát hiện lúc: ${vnTime(alert.created_at)} (giờ Việt Nam)`,
  ];
  const footer = "Email tự động từ GrowDesk. Hãy đánh dấu đã xử lý trên trang Trung tâm cảnh báo.";
  return {
    subject: `[GrowDesk] Cảnh báo an ninh (${severity.toLowerCase()}): ${alert.title}`,
    text: `${lines.join("\n")}\n${link ? `Xem và xử lý: ${link}` : "Xem và xử lý tại Quản trị → Bảo mật → Trung tâm cảnh báo."}\n\n${footer}`,
    html: `<p>${lines.map(escapeHtml).join("<br>")}<br>${link ? `Xem và xử lý: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`
      : "Xem và xử lý tại Quản trị → Bảo mật → Trung tâm cảnh báo."}</p><p style="color:#64748b;font-size:13px">${footer}</p>`,
  };
}

/**
 * Emails the platform admins about new security alerts. Claims keep concurrent runs apart; an alert
 * whose email fails is retried on later runs, up to 5 attempts.
 */
export async function dispatchSecurityAlerts(db: AdminClient) {
  const claimed = await db.rpc("security_claim_alert_notifications");
  if (claimed.error) return { sent: 0, failed: 0, error: "claim_failed" };
  const alerts = (claimed.data ?? []) as SecurityAlert[];
  if (!alerts.length) return { sent: 0, failed: 0, error: null };

  const finish = async (id: number, reason: string | null) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await db.rpc("security_finish_alert_notification", { p_id: id, p_error: reason }).abortSignal(AbortSignal.timeout(2_500));
        if (!result.error) return;
      } catch {
        // Retry the database write without sending the email again.
      }
    }
  };
  const failAll = async (reason: string, error: string) => {
    await Promise.all(alerts.map((alert) => finish(alert.id, reason)));
    return { sent: 0, failed: alerts.length, error };
  };

  const recipients = await db.rpc("monitor_alert_recipients");
  const emails = ((recipients.data ?? []) as { email: string }[]).map((row) => row.email).filter(Boolean);
  if (recipients.error || !emails.length) return failAll("Chưa có quản trị viên nền tảng có email", "no_recipients");

  let mailer: Awaited<ReturnType<typeof applicationMailer>>;
  try {
    mailer = await applicationMailer();
  } catch {
    return failAll("Không khởi tạo được dịch vụ gửi email", "mailer_unavailable");
  }

  let sent = 0;
  let failed = 0;
  for (const alert of alerts) {
    let reason: string | null = null;
    try {
      await mailer.transporter.sendMail({
        from: mailer.from, to: mailer.from, bcc: emails,
        messageId: `<security-alert-${alert.id}@${mailer.from.address.split("@").at(-1)}>`,
        ...message(alert),
      });
      sent += 1;
    } catch {
      failed += 1;
      reason = "Dịch vụ email báo lỗi khi gửi";
    }
    await finish(alert.id, reason);
  }
  return { sent, failed, error: null };
}
