import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import AccountAvatar from "@/components/ui/account-avatar";
import { uploadedAvatarUrl } from "@/lib/avatar/url";
import { requirePlatformPermission } from "@/lib/platform-account";
import { actionLabel, actionTone, activityGroups, detailLines, type ActivityGroup } from "@/lib/admin/activity-labels";
import { staffRoleLabels } from "@/lib/platform-staff-role";
import { deviceLabel } from "@/lib/security/device";
import Pager from "@/components/ui/pager";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard, { StatDelta } from "@/components/ui/stat-card";
import "../../admin-list.css";
import "../security.css";

export const metadata = { title: "Nhật ký thao tác nhân viên | Quản trị" };

const pageSize = 20;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const periods = { "": "Mọi lúc", "1": "24 giờ qua", "7": "7 ngày qua", "30": "30 ngày qua" } as const;
type Period = keyof typeof periods;
const roleNames: Record<string, string> = { admin: "Quản trị viên", ...staffRoleLabels, none: "Không còn quyền" };
const levelBadges: Record<string, string> = { "is-critical": " ui-badge-danger", "is-warning": " ui-badge-warning", "is-current": "" };
const levelNames: Record<string, string> = { "is-critical": "Nhạy cảm", "is-warning": "Quan trọng", "is-current": "Thường" };

type Row = {
  id: number; occurred_at: string; actor_id: string | null; actor_email: string | null; actor_name: string | null; actor_role: string | null;
  action: string; target_type: string | null; target_id: string | null; target_label: string | null; store_id: string | null; store_name: string | null;
  detail: Record<string, unknown> | null; ip: string | null; user_agent: string | null; total: number;
};
type Actor = { actor_id: string; email: string | null; display_name: string | null; role: string | null; actions: number };
type Summary = { total: number; sensitive: number; actors: number; today: number; previous_total: number | null; previous_sensitive: number | null };
type Query = { q?: string; actor?: string; role?: string; group?: string; period?: string; page?: string; view?: string };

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

const targetText = (row: Row) => row.store_name ?? row.target_label ?? (row.target_id ? `#${row.target_id.slice(0, 8)}` : "—");
/** Uploaded avatars of the people on this page (only platform staff with system.manage reach it). */
async function actorAvatars(rows: Row[]) {
  const ids = [...new Set(rows.map((row) => row.actor_id).filter((id): id is string => Boolean(id)))];
  const avatars = new Map<string, string>();
  if (!ids.length) return avatars;
  try {
    const { data } = await createAdminClient().from("profiles").select("id, avatar_path").in("id", ids);
    for (const profile of (data ?? []) as { id: string; avatar_path: string | null }[]) {
      const url = uploadedAvatarUrl(profile.avatar_path);
      if (url) avatars.set(profile.id, url);
    }
  } catch {
    // Letters instead of pictures; the log itself still shows.
  }
  return avatars;
}

const personName = (row: Row) => row.actor_name ?? row.actor_email ?? (row.actor_id ? "Tài khoản đã xóa" : "Không rõ");
const initial = (name: string) => name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?";

/** Change against the period before, as a whole percent; null when there is nothing to compare. */
function trend(now: number, before: number | null | undefined) {
  if (before === null || before === undefined || before === 0) return null;
  return Math.round(((now - before) / before) * 100);
}

export default async function StaffActivityPage({ searchParams }: { searchParams: Promise<Query> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const search = typeof query.q === "string" ? query.q.trim().slice(0, 80) : "";
  const actor = typeof query.actor === "string" && uuid.test(query.actor) ? query.actor : null;
  const role = typeof query.role === "string" && Object.hasOwn(roleNames, query.role) ? query.role : "";
  const group: ActivityGroup = typeof query.group === "string" && Object.hasOwn(activityGroups, query.group) ? query.group as ActivityGroup : "";
  const period: Period = typeof query.period === "string" && Object.hasOwn(periods, query.period) ? query.period as Period : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const viewId = typeof query.view === "string" && /^[1-9]\d{0,17}$/.test(query.view) ? query.view : null;
  const since = sinceFor(period);
  const [log, actorsResult, summaryResult, viewResult] = await Promise.all([
    supabase.rpc("admin_activity", {
      p_actor: actor, p_group: group || null, p_since: since, p_offset: (page - 1) * pageSize, p_limit: pageSize,
      p_search: search || null, p_role: role || null,
    }),
    supabase.rpc("admin_activity_actors"),
    supabase.rpc("admin_activity_summary", { p_since: since }),
    viewId ? supabase.rpc("admin_activity", { p_id: Number(viewId), p_limit: 1 }) : Promise.resolve({ data: null, error: null }),
  ]);
  const rows = (log.data ?? []) as Row[];
  const total = rows[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const actors = (actorsResult.data ?? []) as Actor[];
  const summary = summaryResult.data as Summary | null;
  const selected = ((viewResult.data ?? []) as Row[])[0] ?? null;
  const filtered = Boolean(search || actor || role || group || period);
  const avatars = await actorAvatars([...rows, ...(selected ? [selected] : [])]);

  const href = (next: Partial<Record<keyof Query, string | number | null>>) => {
    const values: Record<string, string | number | null | undefined> = { q: search, actor, role, group, period, page, view: viewId, ...next };
    const params = new URLSearchParams();
    for (const key of ["q", "actor", "role", "group", "period", "page", "view"]) {
      const value = values[key];
      if (value === null || value === undefined || value === "" || (key === "page" && Number(value) <= 1)) continue;
      params.set(key, String(value));
    }
    const q = params.toString();
    return `/admin/security/staff-activity${q ? `?${q}` : ""}`;
  };
  const totalTrend = trend(summary?.total ?? 0, summary?.previous_total);
  const sensitiveTrend = trend(summary?.sensitive ?? 0, summary?.previous_sensitive);
  const count = (value: number | undefined) => summaryResult.error || value === undefined ? "—" : value.toLocaleString("vi-VN");
  const periodNote = period ? `so với ${periods[period].replace(" qua", "")} trước` : "từ khi bắt đầu ghi";

  const delta = (value: number | null, tone: "neutral" | "negative") => value === null ? undefined
    : <StatDelta tone={value > 0 ? tone : "neutral"} hint={`${value >= 0 ? "Tăng" : "Giảm"} ${Math.abs(value)}% ${periodNote}`}>{value > 0 ? "+" : ""}{value}%</StatDelta>;

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div>
        <h1>Nhật ký thao tác nhân viên</h1>
        <p className="ui-page-meta">Mọi thao tác của quản trị viên và nhân viên GrowDesk trong trang quản trị. Lưu 365 ngày, không ai sửa hay xóa được.</p>
      </div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/admin/security">Tổng quan bảo mật</Link></div>
    </header>

    <section className="ui-stats" aria-label="Tổng quan nhật ký">
      <StatCard label="Tổng thao tác" value={count(summary?.total)} delta={delta(totalTrend, "neutral")} note={totalTrend === null ? periods[period] : periodNote.replace("so", "So")} />
      <StatCard label="Thao tác nhạy cảm" value={count(summary?.sensitive)} delta={delta(sensitiveTrend, "negative")} note="Xóa, khóa, ẩn, hoàn tiền…" />
      <StatCard label="Người thực hiện" value={count(summary?.actors)} note={`${actors.length.toLocaleString("vi-VN")} tài khoản quản trị`} />
      <StatCard label="Hôm nay" value={count(summary?.today)} note="Từ 0 giờ, giờ Việt Nam" />
    </section>

    <div className="sc-split" data-open={selected ? true : undefined}>
      <section className="ui-card" aria-label="Danh sách thao tác">
        <form className="al-tools al-tools-many al-tools-first" method="get" role="search">
          <label className="ui-field al-search">Tìm kiếm<input className="ui-input" type="search" name="q" defaultValue={search} maxLength={80} placeholder="Người, cửa hàng, đối tượng, IP" /></label>
          <label className="ui-field">Người thực hiện<select className="ui-select" name="actor" defaultValue={actor ?? ""}>
            <option value="">Tất cả</option>
            {actors.map((a) => <option key={a.actor_id} value={a.actor_id}>{a.display_name ?? a.email ?? "Tài khoản đã xóa"} ({a.actions.toLocaleString("vi-VN")})</option>)}
          </select></label>
          <label className="ui-field">Vai trò<select className="ui-select" name="role" defaultValue={role}>
            <option value="">Tất cả</option>
            {Object.entries(roleNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label className="ui-field">Loại thao tác<select className="ui-select" name="group" defaultValue={group}>
            {(Object.keys(activityGroups) as ActivityGroup[]).map((key) => <option key={key || "all"} value={key}>{key ? activityGroups[key] : "Tất cả"}</option>)}
          </select></label>
          <label className="ui-field">Thời gian<select className="ui-select" name="period" defaultValue={period}>
            {(Object.keys(periods) as Period[]).map((key) => <option key={key || "all"} value={key}>{periods[key]}</option>)}
          </select></label>
          <button className="ui-btn" type="submit">Lọc</button>
          {filtered && <Link className="ui-link" href="/admin/security/staff-activity">Xóa bộ lọc</Link>}
        </form>
        {log.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được nhật ký. Cần chạy migration 202612140012_admin_activity_filters.sql.</p>
          : rows.length === 0 ? <div className="ui-empty"><b>Chưa có thao tác nào{filtered ? " phù hợp" : ""}</b></div>
            : <div className="ui-table-wrap al-wrap"><table className="ui-table">
              <thead><tr><th scope="col">Thời gian</th><th scope="col">Người thực hiện</th><th scope="col">Hành động</th><th scope="col">Đối tượng</th><th scope="col" className="sc-extra">Mức độ</th><th scope="col" className="sc-extra">IP</th><th scope="col"><span className="sr-only">Chi tiết</span></th></tr></thead>
              <tbody>{rows.map((row) => {
                const tone = actionTone(row.action);
                const link = targetHref(row);
                const name = personName(row);
                const at = new Date(row.occurred_at);
                return <tr key={row.id} aria-current={selected?.id === row.id ? "true" : undefined}>
                  <td className="al-nowrap"><time dateTime={row.occurred_at}>{timeFormat.format(at)}<small>{dateFormat.format(at)}</small></time></td>
                  <td><div className="al-who"><AccountAvatar className="ui-avatar" initial={initial(name)} url={avatars.get(row.actor_id ?? "") ?? null} />
                    <div>{row.actor_id ? <Link href={href({ actor: row.actor_id, page: 1, view: null })} title={row.actor_email ?? undefined}>{name}</Link> : name}<small>{row.actor_role ? roleNames[row.actor_role] ?? row.actor_role : "Không còn quyền"}</small></div></div></td>
                  <td className="sc-any">{actionLabel(row.action)}</td>
                  <td className="sc-any">{link ? <Link className="al-store" href={link} title={targetText(row)}>{targetText(row)}</Link> : targetText(row)}</td>
                  <td className="sc-extra"><span className={`ui-badge${levelBadges[tone]}`}>{levelNames[tone]}</span></td>
                  <td className="sc-extra sc-any">{row.ip ?? "—"}</td>
                  <td className="al-end"><Link className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" href={href({ view: row.id })} aria-label={`Xem chi tiết: ${actionLabel(row.action)}`} title="Xem chi tiết" scroll={false}><SidebarIcon name="eye" /></Link></td>
                </tr>;
              })}</tbody>
            </table></div>}
        <Pager page={page} pages={pages} total={total} unit="thao tác" href={(next) => href({ page: next, view: null })} />
      </section>

      {selected && <aside className="ui-card sc-detail" aria-labelledby="sa-detail-title">
        <header className="ui-card-head"><h2 id="sa-detail-title">Chi tiết thao tác</h2>
          <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-btn-icon" href={href({ view: null })} scroll={false} aria-label="Đóng chi tiết"><SidebarIcon name="close" /></Link></header>
        <div className="al-who"><AccountAvatar className="ui-avatar" initial={initial(personName(selected))} url={avatars.get(selected.actor_id ?? "") ?? null} />
          <div><b>{personName(selected)}</b><small>{selected.actor_role ? roleNames[selected.actor_role] ?? selected.actor_role : "Không còn quyền"}</small>{selected.actor_name && selected.actor_email && <small>{selected.actor_email}</small>}</div></div>
        <dl className="al-fields">
          <div><dt>Hành động</dt><dd>{actionLabel(selected.action)}</dd></div>
          <div><dt>Mức độ</dt><dd><span className={`ui-badge${levelBadges[actionTone(selected.action)]}`}>{levelNames[actionTone(selected.action)]}</span></dd></div>
          <div><dt>Thời gian</dt><dd><time dateTime={selected.occurred_at}>{timeFormat.format(new Date(selected.occurred_at))} {dateFormat.format(new Date(selected.occurred_at))}</time></dd></div>
          <div><dt>Đối tượng</dt><dd>{targetHref(selected) ? <Link className="ui-link" href={targetHref(selected)!}>{targetText(selected)}</Link> : targetText(selected)}{selected.store_name && selected.target_label && selected.target_label !== selected.store_name && <>, {selected.target_label}</>}</dd></div>
          <div><dt>Địa chỉ IP</dt><dd>{selected.ip ?? "Không ghi nhận"}</dd></div>
          <div><dt>Thiết bị</dt><dd>{selected.user_agent ? deviceLabel(selected.user_agent) : "Không ghi nhận"}</dd></div>
        </dl>
        {detailLines(selected.detail).length > 0 && <><h3 className="al-sub">Thông tin bổ sung</h3>
          <dl className="al-fields">{detailLines(selected.detail).map((line) => <div key={line.label}><dt>{line.label}</dt><dd>{line.value}</dd></div>)}</dl></>}
        <h3 className="al-sub">Kỹ thuật</h3>
        <dl className="al-fields">
          <div><dt>Mã nhật ký</dt><dd>#{selected.id}</dd></div>
          <div><dt>Mã hành động</dt><dd>{selected.action}</dd></div>
          {selected.target_id && <div><dt>Mã đối tượng</dt><dd>{selected.target_id}</dd></div>}
          {selected.user_agent && <div><dt>Trình duyệt</dt><dd>{selected.user_agent}</dd></div>}
        </dl>
      </aside>}
    </div>
  </main>;
}
