import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { metricLabels, severityLabels } from "@/lib/monitoring/alerts";
import { MonitorFilters, MonitorHeader, Pill, StatusBanner, monitorClock, rangeLabel, type Tone } from "./monitor-ui";
import { saveRule, setMonitoringGrant, toggleRule, updateIncident } from "./actions";
import "./overview.css";
import "./database.css";
import "./security.css";
import "./alerts.css";

/*
 * Alert configuration (platform admins only): the rules monitor_evaluate() checks every minute,
 * the incidents they opened, who receives the e-mails, and which dedicated staff accounts may read
 * the technical monitoring pages (monitor_read_grants).
 */

type Rule = { id: string; name: string; metric: string; comparison: string; threshold: number; window_minutes: number; cooldown_minutes: number; severity: string; enabled: boolean };
type Incident = { id: string; created_at: string; status: string; observed: number | null; notified_at: string | null; notify_error: string | null; monitor_rules: { name: string; severity: string; metric: string } | null };

const severityTone: Record<string, Tone> = { low: "neutral", medium: "warning", high: "serious", critical: "critical" };
const incidentStates: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Đang mở", tone: "critical" }, acknowledged: { label: "Đã tiếp nhận", tone: "warning" }, resolved: { label: "Đã xử lý", tone: "good" },
};
const metricUnit = (metric: string) => metricLabels[metric]?.unit ?? "";
const valueWithUnit = (value: number | null, metric: string) => (value == null ? "—" : `${Math.round(Number(value) * 10) / 10}${metricUnit(metric)}`);

function RuleFields({ rule }: { rule?: Rule }) {
  return <form action={saveRule} className="mon-rule-form">
    <input type="hidden" name="id" value={rule?.id ?? ""} />
    <label className="is-wide">Tên quy tắc<input name="name" defaultValue={rule?.name} required maxLength={100} placeholder="Ví dụ: Webhook thanh toán lỗi nhiều" /></label>
    <label className="is-wide">Chỉ số<select name="metric" defaultValue={rule?.metric ?? "api_error_rate"}>
      {Object.entries(metricLabels).map(([key, m]) => <option key={key} value={key}>{m.label}{m.unit ? ` (${m.unit.trim()})` : ""}</option>)}
    </select></label>
    <label>Điều kiện<select name="comparison" defaultValue={rule?.comparison ?? "gt"}><option value="gt">Lớn hơn</option><option value="lt">Nhỏ hơn</option></select></label>
    <label>Ngưỡng<input type="number" step="any" min="0" name="threshold" defaultValue={rule?.threshold} required /></label>
    <label>Trong (phút)<input type="number" name="window" min={1} max={1440} defaultValue={rule?.window_minutes ?? 5} required /></label>
    <label>Chờ trước khi báo lại (phút)<input type="number" name="cooldown" min={1} max={1440} defaultValue={rule?.cooldown_minutes ?? 30} required /></label>
    <label>Mức độ<select name="severity" defaultValue={rule?.severity ?? "medium"}>
      {Object.entries(severityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <button type="submit" className="mon-rule-save">{rule ? "Lưu thay đổi" : "Tạo quy tắc"}</button>
  </form>;
}

export default async function AlertsPage({ hours }: { hours: number }) {
  await connection();
  const db = createAdminClient();
  const since = new Date(new Date().getTime() - hours * 3_600_000).toISOString();

  const [rules, incidents, openIncidents, recipients, grants, admins, users] = await Promise.all([
    db.from("monitor_rules").select("*").order("created_at", { ascending: true }),
    db.from("monitor_incidents").select("id, created_at, status, observed, notified_at, notify_error, monitor_rules(name, severity, metric)").gte("created_at", since).order("created_at", { ascending: false }).limit(50),
    db.from("monitor_incidents").select("id", { count: "exact", head: true }).neq("status", "resolved"),
    db.rpc("monitor_alert_recipients"),
    db.from("monitor_read_grants").select("user_id, created_at").order("created_at"),
    db.from("platform_admins").select("user_id"),
    db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  if (rules.error || incidents.error) throw Error("Không đọc được cảnh báo");
  const ruleRows = (rules.data ?? []) as Rule[];
  const incidentRows = (incidents.data ?? []) as unknown as Incident[];
  const open = openIncidents.count ?? 0;
  const emails = recipients.error ? null : ((recipients.data ?? []) as { email: string }[]).map((r) => r.email).filter(Boolean);

  // Dedicated staff accounts (no full admin role) can be granted read access to the monitoring pages.
  const adminIds = new Set((admins.data ?? []).map((a) => a.user_id as string));
  const staff = (users.data?.users ?? []).filter((u) => u.app_metadata?.account_kind === "platform_admin" && !adminIds.has(u.id));
  const granted = new Set((grants.data ?? []).map((g) => g.user_id as string));
  const label = (id: string) => { const u = users.data?.users.find((x) => x.id === id); return (u?.user_metadata?.display_name as string | undefined) || u?.email || `Tài khoản ${id.slice(0, 8)}`; };

  const banner: { tone: Tone; title: string; detail: string } = open
    ? { tone: "critical", title: `${open} sự cố chưa xử lý`, detail: "Tiếp nhận để báo cho đồng đội biết bạn đang xem, rồi đánh dấu Đã xử lý khi xong." }
    : !ruleRows.some((r) => r.enabled) ? { tone: "serious", title: "Chưa có quy tắc nào đang bật", detail: "Hệ thống sẽ không mở sự cố hay gửi email cảnh báo." }
      : { tone: "good", title: "Không có sự cố đang mở", detail: `${ruleRows.filter((r) => r.enabled).length} quy tắc đang được kiểm tra mỗi phút.` };

  return (
    <main className="admin-content mon-ov">
      <MonitorHeader crumb="Cấu hình cảnh báo" title="Cấu hình cảnh báo" description="Quy tắc được kiểm tra mỗi phút; khi vượt ngưỡng, hệ thống mở sự cố và gửi email cho quản trị viên." />
      <MonitorFilters path="/admin/monitoring/alerts" hours={hours} />
      <StatusBanner tone={banner.tone} title={banner.title}>{banner.detail}</StatusBanner>

      <section className="mon-panel mon-db-queries" aria-labelledby="mon-al-incidents">
        <header><h2 id="mon-al-incidents">Sự cố</h2><span className="mon-db-hint">Mở trong {rangeLabel(hours)} · mới nhất trước</span></header>
        {incidentRows.length ? <ol className="mon-sec-log">{incidentRows.map((incident) => {
          const state = incidentStates[incident.status] ?? { label: incident.status, tone: "neutral" as Tone };
          const rule = incident.monitor_rules;
          return <li key={incident.id} data-tone={state.tone === "good" ? "good" : severityTone[rule?.severity ?? ""] === "critical" || severityTone[rule?.severity ?? ""] === "serious" ? "critical" : "warning"}>
            <Pill tone={state.tone}>{state.label}</Pill>
            <div className="mon-sec-copy">
              <b>{rule?.name ?? "Quy tắc đã xóa"}</b>
              <small>Giá trị đo {valueWithUnit(incident.observed, rule?.metric ?? "")} · {severityLabels[rule?.severity ?? ""] ?? rule?.severity} · {incident.notified_at ? `đã gửi email ${monitorClock.format(new Date(incident.notified_at))}` : incident.notify_error ? `chưa gửi được email: ${incident.notify_error}` : "chưa gửi email"}</small>
            </div>
            <div className="mon-al-actions">
              <time dateTime={incident.created_at}>{monitorClock.format(new Date(incident.created_at))}</time>
              {incident.status !== "resolved" && <form action={updateIncident}>
                <input type="hidden" name="id" value={incident.id} />
                {incident.status === "open" && <button name="status" value="acknowledged">Tiếp nhận</button>}
                <button name="status" value="resolved" className="is-primary">Đã xử lý</button>
              </form>}
            </div>
          </li>;
        })}</ol> : <p className="mon-db-empty">Không có sự cố nào trong {rangeLabel(hours)}.</p>}
      </section>

      <section className="mon-panel mon-db-queries" aria-labelledby="mon-al-rules">
        <header><h2 id="mon-al-rules">Quy tắc</h2><span className="mon-db-hint">{ruleRows.filter((r) => r.enabled).length}/{ruleRows.length} đang bật</span></header>
        <ul className="mon-rules">{ruleRows.map((rule) => {
          const metric = metricLabels[rule.metric] ?? { label: rule.metric, unit: "" };
          return <li key={rule.id} data-off={!rule.enabled || undefined}>
            <details>
              <summary>
                <span className="mon-rule-main">
                  <b>{rule.name}</b>
                  <small>{metric.label} {rule.comparison === "lt" ? "<" : ">"} {Number(rule.threshold).toLocaleString("vi-VN")}{metric.unit} trong {rule.window_minutes} phút · báo lại sau {rule.cooldown_minutes} phút</small>
                </span>
                <Pill tone={severityTone[rule.severity] ?? "neutral"}>{severityLabels[rule.severity] ?? rule.severity}</Pill>
                <span className="mon-rule-edit">Sửa</span>
              </summary>
              <RuleFields rule={rule} />
            </details>
            <form action={toggleRule} className="mon-rule-toggle">
              <input type="hidden" name="id" value={rule.id} />
              <input type="hidden" name="enabled" value={String(!rule.enabled)} />
              <button type="submit" role="switch" aria-checked={rule.enabled} aria-label={`${rule.enabled ? "Tắt" : "Bật"} quy tắc ${rule.name}`}><span aria-hidden="true" /></button>
            </form>
          </li>;
        })}</ul>
        <p className="mon-footnote">Tỷ lệ lỗi API chỉ tính lỗi máy chủ (5xx); yêu cầu bị từ chối (4xx) như webhook sai khóa không tính. Tỷ lệ lỗi và thời gian phản hồi API chỉ được đánh giá khi có ít nhất 5 yêu cầu trong khung thời gian; riêng 3 lỗi 5xx trở lên vẫn báo dù ít yêu cầu.</p>
        <details className="mon-rule-new">
          <summary>+ Thêm quy tắc</summary>
          <RuleFields />
        </details>
      </section>

      <div className="mon-grid">
        <section className="mon-panel" aria-labelledby="mon-al-email">
          <header><h2 id="mon-al-email">Email cảnh báo</h2></header>
          {emails === null ? <p className="mon-db-empty">Chưa đọc được danh sách người nhận (cần migration 202612020008).</p>
            : emails.length ? <ul className="mon-list">{emails.map((email) => <li key={email}><div><b>{email}</b><small>Quản trị viên nền tảng</small></div></li>)}</ul>
              : <p className="mon-db-empty">Chưa có quản trị viên nền tảng nào có email.</p>}
          <p className="mon-footnote">Email chỉ được gửi khi có lịch gọi <code>/api/monitoring/collect</code> mỗi phút (xem <code>docs/system-monitoring.md</code>).</p>
        </section>

        <section className="mon-panel" aria-labelledby="mon-al-grants">
          <header><h2 id="mon-al-grants">Quyền đọc giám sát kỹ thuật</h2></header>
          <p className="mon-db-empty">Cho nhân viên nền tảng (không phải quản trị viên) xem các trang Hạ tầng, Database, API, Dịch vụ, Lỗi và Tác vụ nền.</p>
          {granted.size ? <ul className="mon-list">{[...granted].map((id) => <li key={id}>
            <div><b>{label(id)}</b><small>Đang có quyền đọc</small></div>
            <form action={setMonitoringGrant}><input type="hidden" name="user_id" value={id} /><button name="operation" value="revoke" className="mon-al-revoke">Thu hồi</button></form>
          </li>)}</ul> : <p className="mon-db-empty">Chưa cấp quyền cho ai.</p>}
          {staff.some((u) => !granted.has(u.id)) ? <form action={setMonitoringGrant} className="mon-al-grant">
            <label><span className="sr-only">Nhân viên nền tảng</span><select name="user_id" required defaultValue="">
              <option value="" disabled>Chọn nhân viên nền tảng…</option>
              {staff.filter((u) => !granted.has(u.id)).map((u) => <option key={u.id} value={u.id}>{label(u.id)}</option>)}
            </select></label>
            <button name="operation" value="grant">Cấp quyền đọc</button>
          </form> : <p className="mon-footnote">Không còn nhân viên nền tảng nào để cấp quyền.</p>}
        </section>
      </div>
    </main>
  );
}
