import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { actionLabel, actionTone, activityGroups, detailLines, type ActivityGroup } from "@/lib/admin/activity-labels";
import { deviceLabel } from "@/lib/security/device";
import "../security.css";
import "./staff-activity.css";

export const metadata = { title: "Nhật ký thao tác nhân viên | Quản trị" };

const pageSize = 50;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
const periods = { "": "Mọi lúc", "1": "24 giờ", "7": "7 ngày", "30": "30 ngày" } as const;
type Period = keyof typeof periods;

type Row = {
  id: number; occurred_at: string; actor_id: string | null; actor_email: string | null; actor_name: string | null; action: string;
  target_type: string | null; target_id: string | null; target_label: string | null; store_id: string | null; store_name: string | null;
  detail: Record<string, unknown> | null; ip: string | null; user_agent: string | null; total: number;
};
type Actor = { actor_id: string; email: string | null; display_name: string | null; actions: number; last_at: string | null };

/** Start of the chosen period, or null for all time. */
function sinceFor(period: Period) {
  return period ? new Date(Date.now() - Number(period) * 86_400_000).toISOString() : null;
}

/** Where the target of an action can be opened, when it still has a page. */
function targetHref(row: Row) {
  if (row.store_id) return `/admin/stores/${row.store_id}`;
  if (!row.target_id) return null;
  switch (row.target_type) {
    case "account": return uuid.test(row.target_id) ? `/admin/accounts/${row.target_id}` : null;
    case "staff": return uuid.test(row.target_id) ? `/admin/admins/${row.target_id}` : null;
    case "plan": return `/admin/plans#plan-${row.target_id}`;
    case "invoice": return uuid.test(row.target_id) ? `/admin/invoices/${row.target_id}` : null;
    case "legal": return uuid.test(row.target_id) ? `/admin/legal/${row.target_id}` : null;
    case "review": return "/admin/reviews?view=all";
    default: return null;
  }
}

export default async function StaffActivityPage({ searchParams }: { searchParams: Promise<{ actor?: string; group?: string; period?: string; page?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const actor = typeof query.actor === "string" && uuid.test(query.actor) ? query.actor : null;
  const group: ActivityGroup = typeof query.group === "string" && Object.hasOwn(activityGroups, query.group) ? query.group as ActivityGroup : "";
  const period: Period = typeof query.period === "string" && Object.hasOwn(periods, query.period) ? query.period as Period : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const since = sinceFor(period);
  const [log, actorsResult] = await Promise.all([
    supabase.rpc("admin_activity", { p_actor: actor, p_group: group || null, p_since: since, p_offset: (page - 1) * pageSize, p_limit: pageSize }),
    supabase.rpc("admin_activity_actors"),
  ]);
  const rows = (log.data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const actors = (actorsResult.data ?? []) as Actor[];
  const filtered = Boolean(actor || group || period);
  const href = (next: { actor?: string | null; group?: ActivityGroup; period?: Period; page?: number }) => {
    const params = new URLSearchParams();
    const a = next.actor === undefined ? actor : next.actor;
    const g = next.group ?? group;
    const p = next.period ?? period;
    if (a) params.set("actor", a);
    if (g) params.set("group", g);
    if (p) params.set("period", p);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const q = params.toString();
    return `/admin/security/staff-activity${q ? `?${q}` : ""}`;
  };
  const actorLabel = (a: Actor) => a.display_name ? `${a.display_name} · ${a.email ?? "—"}` : a.email ?? "Tài khoản đã xóa";

  return <main className="admin-content security-page">
    <header className="security-heading">
      <div>
        <div className="dashboard-kicker">HỆ THỐNG / BẢO MẬT / NHẬT KÝ THAO TÁC NHÂN VIÊN</div>
        <h1 className="admin-page-title">Nhật ký thao tác nhân viên</h1>
        <p>Mọi thao tác của quản trị viên và nhân viên GrowDesk trong trang quản trị: ai làm, lúc nào, trên đối tượng nào, từ thiết bị nào. Lưu 365 ngày, không ai sửa hay xóa được.</p>
      </div>
      <Link className="security-secondary" href="/admin/security">Tổng quan bảo mật →</Link>
    </header>

    <section className="security-panel" aria-labelledby="staff-activity-title">
      <header><div><h2 id="staff-activity-title">Thao tác</h2><p>{log.error ? "Không tải được nhật ký." : `${total.toLocaleString("vi-VN")} thao tác${filtered ? " phù hợp" : ""} · mới nhất trước.`}</p></div></header>
      <form className="staff-activity-filters" method="get">
        <label><span>Nhân viên</span>
          <select name="actor" defaultValue={actor ?? ""}>
            <option value="">Tất cả nhân viên</option>
            {actors.map((a) => <option key={a.actor_id} value={a.actor_id}>{actorLabel(a)} ({a.actions.toLocaleString("vi-VN")})</option>)}
          </select>
        </label>
        <label><span>Thời gian</span>
          <select name="period" defaultValue={period}>
            {(Object.keys(periods) as Period[]).map((key) => <option key={key || "all"} value={key}>{periods[key]}</option>)}
          </select>
        </label>
        <label><span>Loại thao tác</span>
          <select name="group" defaultValue={group}>
            {(Object.keys(activityGroups) as ActivityGroup[]).map((key) => <option key={key || "all"} value={key}>{key ? activityGroups[key] : "Tất cả loại"}</option>)}
          </select>
        </label>
        <div className="staff-activity-filter-actions"><button type="submit">Lọc</button>{filtered && <Link href="/admin/security/staff-activity">Xóa bộ lọc</Link>}</div>
      </form>
      {log.error ? <p className="security-note is-error" role="alert">Không tải được nhật ký. Cần chạy migration 202612140011_admin_activity_log.sql.</p>
        : rows.length === 0 ? <p className="security-empty">Chưa có thao tác nào{filtered ? " phù hợp" : ""}.</p>
          : <div className="security-table-wrap"><table className="security-table staff-activity-table">
            <thead><tr><th scope="col">Thời gian</th><th scope="col">Nhân viên</th><th scope="col">Thao tác</th><th scope="col">Đối tượng</th><th scope="col">Chi tiết</th><th scope="col">Thiết bị</th></tr></thead>
            <tbody>{rows.map((row) => {
              const link = targetHref(row);
              const target = row.store_name ?? row.target_label ?? (row.target_id ? `#${row.target_id.slice(0, 8)}` : null);
              const lines = detailLines(row.detail);
              return <tr key={row.id}>
                <td><time dateTime={row.occurred_at}>{clock.format(new Date(row.occurred_at))}</time></td>
                <td>{row.actor_id ? <><Link href={href({ actor: row.actor_id, page: 1 })}>{row.actor_name ?? row.actor_email ?? "Tài khoản đã xóa"}</Link>{row.actor_name && <small>{row.actor_email}</small>}</> : <span className="security-system">Không rõ</span>}</td>
                <td><span className={`security-pill ${actionTone(row.action)}`}>{actionLabel(row.action)}</span></td>
                <td>{target ? link ? <Link href={link}>{target}</Link> : <span>{target}</span> : "—"}{row.store_name && row.target_label && row.target_label !== row.store_name && <small>{row.target_label}</small>}</td>
                <td>{lines.length ? <ul className="staff-activity-detail">{lines.slice(0, 6).map((line) => <li key={line.label}><span>{line.label}</span><b>{line.value}</b></li>)}</ul> : <span className="security-system">—</span>}</td>
                <td>{row.user_agent || row.ip ? <><span>{deviceLabel(row.user_agent)}</span>{row.ip && <small>{row.ip}</small>}</> : <span className="security-system">—</span>}</td>
              </tr>;
            })}</tbody>
          </table></div>}
      {(page > 1 || page * pageSize < total) && <nav className="security-pagination" aria-label="Phân trang nhật ký">
        <span>Trang {page}</span>
        <div>{page > 1 && <Link href={href({ page: page - 1 })}>← Mới hơn</Link>}{page * pageSize < total && <Link href={href({ page: page + 1 })}>Cũ hơn →</Link>}</div>
      </nav>}
    </section>
  </main>;
}
