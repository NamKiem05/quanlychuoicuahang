import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import Toast from "@/components/ui/toast";
import { alertKindLabels, alertSeverityLabels, alertStatusLabels, alertSummary, type SecurityAlert } from "@/lib/security/alert-labels";
import { updateAlert } from "./actions";
import "../security.css";

export const metadata = { title: "Trung tâm cảnh báo | Quản trị" };

const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const views = { open: "Chưa xử lý", new: "Mới", resolved: "Đã xử lý", all: "Tất cả" } as const;
type View = keyof typeof views;
const messages: Record<string, { text: string; variant: "success" | "error" }> = {
  seen: { text: "Đã đánh dấu đã xem.", variant: "success" },
  resolved: { text: "Đã đánh dấu đã xử lý.", variant: "success" },
  new: { text: "Đã mở lại cảnh báo.", variant: "success" },
  gone: { text: "Cảnh báo không còn.", variant: "error" },
  invalid: { text: "Yêu cầu không hợp lệ.", variant: "error" },
  failed: { text: "Chưa cập nhật được cảnh báo. Hãy thử lại.", variant: "error" },
};
const severityTone: Record<string, string> = { medium: "is-warning", high: "is-critical", critical: "is-critical" };
const emailLabels: Record<string, string> = { pending: "Đang chờ gửi email", sent: "Đã gửi email", failed: "Gửi email thất bại" };

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ view?: string; message?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const view: View = typeof query.view === "string" && Object.hasOwn(views, query.view) ? query.view as View : "open";
  const [list, counts] = await Promise.all([
    supabase.rpc("admin_security_alerts", { p_status: view === "all" ? null : view, max_rows: 300 }),
    supabase.rpc("admin_security_alert_counts"),
  ]);
  const rows = (list.data ?? []) as SecurityAlert[];
  const count = (counts.data as { new_count: number; open_count: number }[] | null)?.[0];
  const message = query.message ? messages[query.message] : undefined;
  const num = (value: number | undefined) => counts.error || value == null ? "—" : value.toLocaleString("vi-VN");

  return <main className="admin-content security-page">
    {message && <Toast message={message.text} variant={message.variant} />}
    <header className="security-heading">
      <div>
        <div className="dashboard-kicker">HỆ THỐNG / BẢO MẬT / TRUNG TÂM CẢNH BÁO</div>
        <h1 className="admin-page-title">Trung tâm cảnh báo</h1>
        <p>Cảnh báo an ninh tự động. Mỗi cảnh báo mới được gửi email cho quản trị viên nền tảng; lần lặp lại trong cùng giờ được gộp vào một dòng.</p>
      </div>
      <Link className="security-secondary" href="/admin/security/detection">Phát hiện tấn công →</Link>
    </header>
    <section className="security-stats security-stats-2" aria-label="Cảnh báo">
      <Link href="/admin/security/alerts?view=new"><small>Cảnh báo mới</small><strong>{num(count?.new_count)}</strong><span>Chưa ai xem</span></Link>
      <Link href="/admin/security/alerts"><small>Chưa xử lý</small><strong>{num(count?.open_count)}</strong><span>Mới và đã xem</span></Link>
    </section>
    <section className="security-panel" aria-labelledby="alerts-title">
      <header><div><h2 id="alerts-title">Cảnh báo</h2><p>{list.error ? "Không tải được cảnh báo." : `${rows.length.toLocaleString("vi-VN")} cảnh báo · mới trước, rồi theo lần gần nhất.`}</p></div></header>
      <nav className="security-tabs" aria-label="Lọc theo trạng thái">{(Object.keys(views) as View[]).map((key) =>
        <Link key={key} href={key === "open" ? "/admin/security/alerts" : `/admin/security/alerts?view=${key}`} aria-current={view === key ? "true" : undefined}>{views[key]}</Link>)}</nav>
      {list.error ? <p className="security-note is-error" role="alert">Không tải được cảnh báo. Cần chạy migration 202612140007_security_phase2.sql.</p>
        : rows.length === 0 ? <p className="security-empty">{view === "resolved" ? "Chưa có cảnh báo nào được xử lý." : "Không có cảnh báo nào cần xử lý."}</p>
          : <ul className="security-alerts">{rows.map((alert) => <li key={alert.id} data-status={alert.status}>
            <div className="security-alert-head">
              <span className={`security-pill ${severityTone[alert.severity] ?? ""}`}>{alertSeverityLabels[alert.severity] ?? alert.severity}</span>
              <span className="security-alert-kind">{alertKindLabels[alert.kind] ?? alert.kind}</span>
              <span className={`security-pill${alert.status === "new" ? " is-current" : alert.status === "resolved" ? " is-good" : ""}`}>{alertStatusLabels[alert.status]}</span>
            </div>
            <b>{alert.title}</b>
            <p>{alertSummary(alert)}</p>
            <small>
              Lần đầu {clock.format(new Date(alert.created_at))}
              {alert.occurrences > 1 && <> · lặp {alert.occurrences.toLocaleString("vi-VN")} lần, gần nhất {clock.format(new Date(alert.last_seen_at))}</>}
              {" · "}{emailLabels[alert.notify_state] ?? alert.notify_state}
              {alert.handled_at && <> · cập nhật {clock.format(new Date(alert.handled_at))}</>}
            </small>
            {alert.note && <small className="security-alert-note">Ghi chú: {alert.note}</small>}
            <form action={updateAlert} className="security-alert-actions">
              <input type="hidden" name="alert_id" value={alert.id} />
              <input type="hidden" name="view" value={view} />
              {alert.status !== "resolved" && <input name="note" maxLength={500} placeholder="Ghi chú cách xử lý (không bắt buộc)" aria-label="Ghi chú cách xử lý" />}
              {alert.status === "new" && <button type="submit" name="status" value="seen" className="security-secondary-button">Đã xem</button>}
              {alert.status !== "resolved" ? <button type="submit" name="status" value="resolved">Đã xử lý</button>
                : <button type="submit" name="status" value="new" className="security-secondary-button">Mở lại</button>}
            </form>
          </li>)}</ul>}
    </section>
  </main>;
}
