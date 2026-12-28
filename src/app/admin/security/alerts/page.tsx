import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import Toast from "@/components/ui/toast";
import { alertKindLabels, alertSeverityLabels, alertStatusLabels, alertSummary, type SecurityAlert } from "@/lib/security/alert-labels";
import { updateAlert } from "./actions";
import StatCard from "@/components/ui/stat-card";
import FormDialog from "../../form-dialog";
import "../../admin-list.css";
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
const severityTone: Record<string, string> = { medium: " ui-badge-warning", high: " ui-badge-danger", critical: " ui-badge-danger" };
const statusTone: Record<string, string> = { new: " ui-badge-info", resolved: " ui-badge-success" };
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

  return <main className="admin-content ui-page">
    {message && <Toast message={message.text} variant={message.variant} />}
    <header className="ui-page-head">
      <div>
        <h1>Trung tâm cảnh báo</h1>
        <p className="ui-page-meta">Cảnh báo an ninh tự động, có gửi email cho quản trị viên. Lần lặp lại trong cùng một giờ được gộp vào một dòng.</p>
      </div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/admin/security/detection">Phát hiện tấn công</Link></div>
    </header>
    <section className="ui-stats" data-count="2" aria-label="Cảnh báo">
      <StatCard label="Cảnh báo mới" value={num(count?.new_count)} tone={count?.new_count ? "danger" : undefined} note={<Link href="/admin/security/alerts?view=new">Chưa ai xem</Link>} />
      <StatCard label="Chưa xử lý" value={num(count?.open_count)} note={<Link href="/admin/security/alerts">Mới và đã xem</Link>} />
    </section>
    <section className="ui-card" aria-labelledby="alerts-title">
      <header className="ui-card-head"><div><h2 id="alerts-title">Cảnh báo</h2><p>{list.error ? "Không tải được cảnh báo." : `${rows.length.toLocaleString("vi-VN")} cảnh báo, mới trước, rồi theo lần gần nhất.`}</p></div></header>
      <nav className="ui-segmented sc-filter" aria-label="Lọc theo trạng thái">{(Object.keys(views) as View[]).map((key) =>
        <Link key={key} href={key === "open" ? "/admin/security/alerts" : `/admin/security/alerts?view=${key}`} aria-current={view === key ? "true" : undefined}>{views[key]}</Link>)}</nav>
      {list.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được cảnh báo. Cần chạy migration 202612140007_security_phase2.sql.</p>
        : rows.length === 0 ? <div className="ui-empty"><b>{view === "resolved" ? "Chưa có cảnh báo nào được xử lý" : "Không có cảnh báo nào cần xử lý"}</b></div>
          : <ul className="al-rows sc-alerts">{rows.map((alert) => <li key={alert.id} data-status={alert.status}>
            <div>
              <div className="al-badges">
                <span className={`ui-badge${severityTone[alert.severity] ?? ""}`}>{alertSeverityLabels[alert.severity] ?? alert.severity}</span>
                <span className={`ui-badge${statusTone[alert.status] ?? ""}`}>{alertStatusLabels[alert.status]}</span>
              </div>
              <b>{alert.title}</b>
              <p>{alertSummary(alert)}</p>
              <small>{alertKindLabels[alert.kind] ?? alert.kind}. Lần đầu {clock.format(new Date(alert.created_at))}{alert.occurrences > 1 && <>, lặp {alert.occurrences.toLocaleString("vi-VN")} lần, gần nhất {clock.format(new Date(alert.last_seen_at))}</>}.</small>
              <small>{emailLabels[alert.notify_state] ?? alert.notify_state}{alert.handled_at && <>, cập nhật {clock.format(new Date(alert.handled_at))}</>}.</small>
              {alert.note && <p><b>Ghi chú:</b> {alert.note}</p>}
            </div>
            <div>
              {alert.status === "new" && <form action={updateAlert}><input type="hidden" name="alert_id" value={alert.id} /><input type="hidden" name="view" value={view} />
                <button type="submit" name="status" value="seen" className="ui-btn ui-btn-ghost ui-btn-sm">Đã xem</button></form>}
              {alert.status !== "resolved" ? <FormDialog trigger="Đã xử lý" triggerClassName="ui-btn ui-btn-sm" label={`Đánh dấu đã xử lý: ${alert.title}`} title="Đánh dấu đã xử lý?" note={alert.title}>
                <form action={updateAlert}><input type="hidden" name="alert_id" value={alert.id} /><input type="hidden" name="view" value={view} /><input type="hidden" name="status" value="resolved" />
                  <div className="ui-dialog-body al-dialog-form"><label className="ui-field">Cách xử lý<textarea className="ui-textarea" name="note" rows={3} maxLength={500} defaultValue={alert.note ?? ""} placeholder="Ví dụ: đã gọi chủ quán xác nhận" /><small className="ui-hint">Không bắt buộc.</small></label></div>
                  <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">Đã xử lý</button></div></form>
              </FormDialog>
                : <form action={updateAlert}><input type="hidden" name="alert_id" value={alert.id} /><input type="hidden" name="view" value={view} />
                  <button type="submit" name="status" value="new" className="ui-btn ui-btn-sm">Mở lại</button></form>}
            </div>
          </li>)}</ul>}
    </section>
  </main>;
}
