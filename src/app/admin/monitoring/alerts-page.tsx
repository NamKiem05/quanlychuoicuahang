import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { metricLabels, severityLabels } from "@/lib/monitoring/alerts";
import { MonitorFrame, Panel, Pill, monitorClock, rangeLabel, type Tone } from "./monitor-ui";
import FormDialog from "../form-dialog";
import { saveRule, setMonitoringGrant, toggleRule, updateIncident } from "./actions";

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
const valueWithUnit = (value: number | null, metric: string) => (value == null ? "—" : `${Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}${metricUnit(metric)}`);

function RuleFields({ rule }: { rule?: Rule }) {
  return <form action={saveRule}>
    <input type="hidden" name="id" value={rule?.id ?? ""} />
    <div className="ui-dialog-body al-dialog-form">
      <label className="ui-field"><span className="ui-required">Tên quy tắc</span><input className="ui-input" name="name" defaultValue={rule?.name} required maxLength={100} placeholder="Ví dụ: Webhook thanh toán lỗi nhiều" /></label>
      <label className="ui-field">Chỉ số<select className="ui-select" name="metric" defaultValue={rule?.metric ?? "api_error_rate"}>
        {Object.entries(metricLabels).map(([key, m]) => <option key={key} value={key}>{m.label}{m.unit ? ` (${m.unit.trim()})` : ""}</option>)}
      </select></label>
      <div className="ui-form-grid al-form-3">
        <label className="ui-field">Điều kiện<select className="ui-select" name="comparison" defaultValue={rule?.comparison ?? "gt"}><option value="gt">Lớn hơn</option><option value="lt">Nhỏ hơn</option></select></label>
        <label className="ui-field"><span className="ui-required">Ngưỡng</span><input className="ui-input" type="number" step="any" min="0" name="threshold" defaultValue={rule?.threshold} required /></label>
        <label className="ui-field"><span className="ui-required">Trong (phút)</span><input className="ui-input" type="number" name="window" min={1} max={1440} defaultValue={rule?.window_minutes ?? 5} required /></label>
      </div>
      <div className="ui-form-grid">
        <label className="ui-field"><span className="ui-required">Chờ trước khi báo lại (phút)</span><input className="ui-input" type="number" name="cooldown" min={1} max={1440} defaultValue={rule?.cooldown_minutes ?? 30} required /></label>
        <label className="ui-field">Mức độ<select className="ui-select" name="severity" defaultValue={rule?.severity ?? "medium"}>
          {Object.entries(severityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
    </div>
    <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary">{rule ? "Lưu thay đổi" : "Tạo quy tắc"}</button></div>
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
    <MonitorFrame title="Cấu hình cảnh báo" description="Quy tắc được kiểm tra mỗi phút; khi vượt ngưỡng, hệ thống mở sự cố và gửi email cho quản trị viên."
      path="/admin/monitoring/alerts" hours={hours} banner={banner}>
      <Panel id="mon-al-incidents" title="Sự cố" aside={<span>Mở trong {rangeLabel(hours)}, mới nhất trước</span>}>
        {incidentRows.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Sự cố</th><th scope="col">Mức độ</th><th scope="col" className="ui-num">Giá trị đo</th><th scope="col">Phát hiện</th><th scope="col">Email</th><th scope="col">Trạng thái</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{incidentRows.map((incident) => {
            const state = incidentStates[incident.status] ?? { label: incident.status, tone: "neutral" as Tone };
            const rule = incident.monitor_rules;
            return <tr key={incident.id}>
              <td className="mon-source"><b>{rule?.name ?? "Quy tắc đã xóa"}</b></td>
              <td><Pill tone={severityTone[rule?.severity ?? ""] ?? "neutral"}>{severityLabels[rule?.severity ?? ""] ?? rule?.severity ?? "—"}</Pill></td>
              <td className="ui-num">{valueWithUnit(incident.observed, rule?.metric ?? "")}</td>
              <td className="al-nowrap"><time dateTime={incident.created_at}>{monitorClock.format(new Date(incident.created_at))}</time></td>
              <td>{incident.notified_at ? `Đã gửi ${monitorClock.format(new Date(incident.notified_at))}` : incident.notify_error ? <>Chưa gửi được<small>{incident.notify_error}</small></> : "Chưa gửi"}</td>
              <td><Pill tone={state.tone}>{state.label}</Pill></td>
              <td className="al-end">{incident.status !== "resolved" && <form action={updateIncident} className="mon-acts">
                <input type="hidden" name="id" value={incident.id} />
                {incident.status === "open" && <button name="status" value="acknowledged" className="ui-btn ui-btn-sm">Tiếp nhận</button>}
                <button name="status" value="resolved" className="ui-btn ui-btn-outline ui-btn-sm">Đã xử lý</button>
              </form>}</td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="ui-empty">Không có sự cố nào trong {rangeLabel(hours)}.</p>}
      </Panel>

      <Panel id="mon-al-rules" title={`Quy tắc, ${ruleRows.filter((r) => r.enabled).length}/${ruleRows.length} đang bật`}
        aside={<FormDialog trigger="Thêm quy tắc" triggerClassName="ui-btn ui-btn-primary ui-btn-sm" title="Thêm quy tắc" wide><RuleFields /></FormDialog>}>
        {ruleRows.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Quy tắc</th><th scope="col">Điều kiện</th><th scope="col">Báo lại sau</th><th scope="col">Mức độ</th><th scope="col">Bật</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{ruleRows.map((rule) => {
            const metric = metricLabels[rule.metric] ?? { label: rule.metric, unit: "" };
            return <tr key={rule.id}>
              <td className="mon-source"><b>{rule.name}</b></td>
              <td>{metric.label} {rule.comparison === "lt" ? "nhỏ hơn" : "lớn hơn"} {Number(rule.threshold).toLocaleString("vi-VN")}{metric.unit} trong {rule.window_minutes} phút</td>
              <td className="al-nowrap">{rule.cooldown_minutes} phút</td>
              <td><Pill tone={severityTone[rule.severity] ?? "neutral"}>{severityLabels[rule.severity] ?? rule.severity}</Pill></td>
              <td><form action={toggleRule}>
                <input type="hidden" name="id" value={rule.id} />
                <input type="hidden" name="enabled" value={String(!rule.enabled)} />
                <button type="submit" className="mon-switch" role="switch" aria-checked={rule.enabled} aria-label={`Quy tắc ${rule.name}`} />
              </form></td>
              <td className="al-end"><FormDialog trigger="Sửa" triggerClassName="ui-btn ui-btn-sm" label={`Sửa quy tắc ${rule.name}`} title="Sửa quy tắc" wide><RuleFields rule={rule} /></FormDialog></td>
            </tr>;
          })}</tbody>
        </table></div> : <p className="ui-empty">Chưa có quy tắc nào.</p>}
        <p className="ui-note mon-after">Tỷ lệ lỗi API chỉ tính lỗi máy chủ (5xx); yêu cầu bị từ chối (4xx) như webhook sai khóa không tính. Tỷ lệ lỗi và thời gian phản hồi API chỉ được đánh giá khi có ít nhất 5 yêu cầu trong khung thời gian; riêng 3 lỗi 5xx trở lên vẫn báo dù ít yêu cầu.</p>
      </Panel>

      <div className="mon-grid">
        <Panel id="mon-al-email" title="Email cảnh báo">
          {emails === null ? <p className="ui-empty" role="alert">Chưa đọc được danh sách người nhận (cần migration 202612020008).</p>
            : emails.length ? <ul className="al-rows">{emails.map((email) => <li key={email}><div><b>{email}</b><small>Quản trị viên nền tảng</small></div></li>)}</ul>
              : <p className="ui-empty">Chưa có quản trị viên nền tảng nào có email.</p>}
          <p className="ui-note mon-after">Email chỉ được gửi khi có lịch gọi <code>/api/monitoring/collect</code> mỗi phút (xem <code>docs/system-monitoring.md</code>).</p>
        </Panel>

        <Panel id="mon-al-grants" title="Quyền đọc giám sát kỹ thuật">
          <p className="ui-note">Cho nhân viên nền tảng (không phải quản trị viên) xem các trang Hạ tầng, Cơ sở dữ liệu, Yêu cầu API, Dịch vụ kết nối, Lỗi hệ thống và Tác vụ nền.</p>
          {granted.size ? <ul className="al-rows mon-after">{[...granted].map((id) => <li key={id}>
            <div><b>{label(id)}</b><small>Đang có quyền đọc</small></div>
            <form action={setMonitoringGrant}><input type="hidden" name="user_id" value={id} /><ConfirmSubmit name="operation" value="revoke" className="ui-btn ui-btn-danger-quiet ui-btn-sm" danger confirmLabel="Thu hồi quyền" label={`Thu hồi quyền đọc của ${label(id)}`}
              message={`Thu hồi quyền đọc giám sát của ${label(id)}? Tài khoản này sẽ không mở được các trang giám sát nữa.`}>Thu hồi</ConfirmSubmit></form>
          </li>)}</ul> : <p className="ui-empty mon-after">Chưa cấp quyền cho ai.</p>}
          {staff.some((u) => !granted.has(u.id)) ? <form action={setMonitoringGrant} className="mon-search mon-after">
            <select className="ui-select" name="user_id" required defaultValue="" aria-label="Nhân viên nền tảng">
              <option value="" disabled>Chọn nhân viên nền tảng</option>
              {staff.filter((u) => !granted.has(u.id)).map((u) => <option key={u.id} value={u.id}>{label(u.id)}</option>)}
            </select>
            <button name="operation" value="grant" className="ui-btn">Cấp quyền đọc</button>
          </form> : <p className="ui-note mon-after">Không còn nhân viên nền tảng nào để cấp quyền.</p>}
        </Panel>
      </div>
    </MonitorFrame>
  );
}
