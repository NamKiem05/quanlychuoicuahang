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
import "../security.css";
import "./staff-activity.css";

export const metadata = { title: "Nhật ký thao tác nhân viên | Quản trị" };

const pageSize = 20;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const periods = { "": "Mọi lúc", "1": "24 giờ qua", "7": "7 ngày qua", "30": "30 ngày qua" } as const;
type Period = keyof typeof periods;
const roleNames: Record<string, string> = { admin: "Quản trị viên", ...staffRoleLabels, none: "Không còn quyền" };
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
const avatarTone = (id: string | null) => id ? parseInt(id.replace(/-/g, "").slice(0, 6), 16) % 6 : 0;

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
  const pageNumbers = Array.from(new Set([1, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages))).sort((a, b) => a - b);
  const totalTrend = trend(summary?.total ?? 0, summary?.previous_total);
  const sensitiveTrend = trend(summary?.sensitive ?? 0, summary?.previous_sensitive);
  const count = (value: number | undefined) => summaryResult.error || value === undefined ? "—" : value.toLocaleString("vi-VN");
  const periodNote = period ? `so với ${periods[period].replace(" qua", "")} trước` : "từ khi bắt đầu ghi";

  return <main className="admin-content security-page staff-activity-page">
    <header className="security-heading">
      <div>
        <div className="dashboard-kicker">HỆ THỐNG / BẢO MẬT / NHẬT KÝ THAO TÁC NHÂN VIÊN</div>
        <h1 className="admin-page-title">Nhật ký thao tác nhân viên</h1>
        <p>Mọi thao tác của quản trị viên và nhân viên GrowDesk trong trang quản trị. Lưu 365 ngày, không ai sửa hay xóa được.</p>
      </div>
      <Link className="security-secondary" href="/admin/security">Tổng quan bảo mật →</Link>
    </header>

    <section className="sa-stats" aria-label="Tổng quan nhật ký">
      <article className="sa-stat is-blue"><span className="sa-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5" /></svg></span>
        <div><small>Tổng thao tác</small><strong>{count(summary?.total)}</strong>{totalTrend !== null ? <em className={totalTrend >= 0 ? "is-up" : "is-down"}>{totalTrend >= 0 ? "↑" : "↓"} {Math.abs(totalTrend)}% <span>{periodNote}</span></em> : <em><span>{periods[period]}</span></em>}</div></article>
      <article className="sa-stat is-red"><span className="sa-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 2 20h20L12 3z M12 10v4 M12 17h.01" /></svg></span>
        <div><small>Thao tác nhạy cảm</small><strong>{count(summary?.sensitive)}</strong>{sensitiveTrend !== null ? <em className={sensitiveTrend > 0 ? "is-down" : "is-up"}>{sensitiveTrend >= 0 ? "↑" : "↓"} {Math.abs(sensitiveTrend)}% <span>{periodNote}</span></em> : <em><span>Xóa, khóa, ẩn, hoàn tiền…</span></em>}</div></article>
      <article className="sa-stat is-purple"><span className="sa-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21a7 7 0 0 1 14 0 M17 4a4 4 0 0 1 0 7 M22 21a6 6 0 0 0-4-5.6" /></svg></span>
        <div><small>Người thực hiện</small><strong>{count(summary?.actors)}</strong><em><span>{actors.length.toLocaleString("vi-VN")} tài khoản quản trị</span></em></div></article>
      <article className="sa-stat is-green"><span className="sa-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2" /></svg></span>
        <div><small>Hôm nay</small><strong>{count(summary?.today)}</strong><em><span>Từ 0 giờ, giờ Việt Nam</span></em></div></article>
    </section>

    <form className="sa-toolbar" method="get" role="search">
      <label className="sa-search"><span className="sr-label">Tìm kiếm</span><span aria-hidden="true">⌕</span>
        <input type="search" name="q" defaultValue={search} maxLength={80} placeholder="Tìm người thực hiện, cửa hàng, đối tượng, IP…" /></label>
      <label><span className="sr-label">Người thực hiện</span><select name="actor" defaultValue={actor ?? ""}>
        <option value="">Tất cả người thực hiện</option>
        {actors.map((a) => <option key={a.actor_id} value={a.actor_id}>{a.display_name ?? a.email ?? "Tài khoản đã xóa"} ({a.actions.toLocaleString("vi-VN")})</option>)}
      </select></label>
      <label><span className="sr-label">Vai trò</span><select name="role" defaultValue={role}>
        <option value="">Tất cả vai trò</option>
        {Object.entries(roleNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label><span className="sr-label">Loại thao tác</span><select name="group" defaultValue={group}>
        {(Object.keys(activityGroups) as ActivityGroup[]).map((key) => <option key={key || "all"} value={key}>{key ? activityGroups[key] : "Tất cả hành động"}</option>)}
      </select></label>
      <label><span className="sr-label">Thời gian</span><select name="period" defaultValue={period}>
        {(Object.keys(periods) as Period[]).map((key) => <option key={key || "all"} value={key}>{periods[key]}</option>)}
      </select></label>
      <button type="submit">Lọc</button>
      {filtered && <Link className="sa-clear" href="/admin/security/staff-activity">Xóa bộ lọc</Link>}
    </form>

    <div className={`sa-layout${selected ? " has-detail" : ""}`}>
      <section className="sa-table-card" aria-label="Danh sách thao tác">
        {log.error ? <p className="security-note is-error" role="alert">Không tải được nhật ký. Cần chạy migration 202612140012_admin_activity_filters.sql.</p>
          : rows.length === 0 ? <p className="security-empty">Chưa có thao tác nào{filtered ? " phù hợp" : ""}.</p>
            : <div className="security-table-wrap"><table className="sa-table">
              <thead><tr><th scope="col">Thời gian</th><th scope="col">Người thực hiện</th><th scope="col">Vai trò</th><th scope="col">Hành động</th><th scope="col">Đối tượng</th><th scope="col">Mức độ</th><th scope="col">IP</th><th scope="col" className="sa-col-view">Chi tiết</th></tr></thead>
              <tbody>{rows.map((row) => {
                const tone = actionTone(row.action);
                const link = targetHref(row);
                const name = personName(row);
                const at = new Date(row.occurred_at);
                return <tr key={row.id} aria-current={selected?.id === row.id ? "true" : undefined}>
                  <td className="sa-time"><time dateTime={row.occurred_at}>{dateFormat.format(at)}<small>{timeFormat.format(at)}</small></time></td>
                  <td><div className="sa-person"><AccountAvatar className={`sa-avatar tone-${avatarTone(row.actor_id)}`} initial={initial(name)} url={avatars.get(row.actor_id ?? "") ?? null} />
                    <span>{row.actor_id ? <Link href={href({ actor: row.actor_id, page: 1, view: null })}>{name}</Link> : name}{row.actor_name && <small>{row.actor_email}</small>}</span></div></td>
                  <td>{row.actor_role ? <span className={`sa-role role-${row.actor_role}`}>{roleNames[row.actor_role] ?? row.actor_role}</span> : <span className="sa-role role-none">Không còn quyền</span>}</td>
                  <td className="sa-action">{actionLabel(row.action)}</td>
                  <td className="sa-target">{link ? <Link href={link}>{targetText(row)}</Link> : targetText(row)}</td>
                  <td><span className={`sa-level ${tone}`}>{levelNames[tone]}</span></td>
                  <td className="sa-ip">{row.ip ?? "—"}</td>
                  <td className="sa-col-view"><Link className="sa-view" href={href({ view: row.id })} aria-label={`Xem chi tiết: ${actionLabel(row.action)}`} scroll={false}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg></Link></td>
                </tr>;
              })}</tbody>
            </table></div>}
        <footer className="sa-footer">
          <span>{total ? `Hiển thị ${((page - 1) * pageSize + 1).toLocaleString("vi-VN")}–${Math.min(page * pageSize, total).toLocaleString("vi-VN")} trong tổng số ${total.toLocaleString("vi-VN")} bản ghi` : "0 bản ghi"}</span>
          {pages > 1 && <nav className="sa-pages" aria-label="Phân trang">
            {page > 1 ? <Link href={href({ page: page - 1, view: null })} aria-label="Trang trước">‹</Link> : <span aria-hidden="true">‹</span>}
            {pageNumbers.map((n, index) => <span key={n} className="sa-page-group">{index > 0 && n - pageNumbers[index - 1] > 1 && <span className="sa-gap">…</span>}
              <Link href={href({ page: n, view: null })} aria-current={n === page ? "page" : undefined}>{n.toLocaleString("vi-VN")}</Link></span>)}
            {page < pages ? <Link href={href({ page: page + 1, view: null })} aria-label="Trang sau">›</Link> : <span aria-hidden="true">›</span>}
          </nav>}
        </footer>
      </section>

      {selected && <aside className="sa-detail" aria-labelledby="sa-detail-title">
        <header><span className="sa-detail-icon" aria-hidden="true">i</span><h2 id="sa-detail-title">Chi tiết nhật ký</h2></header>
        <div className="sa-detail-meta"><span className={`sa-level ${actionTone(selected.action)}`}>{levelNames[actionTone(selected.action)]}</span>
          <time dateTime={selected.occurred_at}>{dateFormat.format(new Date(selected.occurred_at))} – {timeFormat.format(new Date(selected.occurred_at))}</time></div>
        <div className="sa-detail-person"><AccountAvatar className={`sa-avatar is-large tone-${avatarTone(selected.actor_id)}`} initial={initial(personName(selected))} url={avatars.get(selected.actor_id ?? "") ?? null} />
          <div><small>Người thực hiện</small><b>{personName(selected)}</b><span>{selected.actor_role ? roleNames[selected.actor_role] ?? selected.actor_role : "Không còn quyền"}{selected.actor_name && selected.actor_email ? ` · ${selected.actor_email}` : ""}</span></div></div>
        <dl className="sa-detail-list">
          <div><dt>Hành động</dt><dd>{actionLabel(selected.action)}</dd></div>
          <div><dt>Đối tượng</dt><dd>{targetHref(selected) ? <Link href={targetHref(selected)!}>{targetText(selected)}</Link> : targetText(selected)}{selected.store_name && selected.target_label && selected.target_label !== selected.store_name && <small>{selected.target_label}</small>}</dd></div>
          <div><dt>Địa chỉ IP</dt><dd className="sa-mono">{selected.ip ?? "Không ghi nhận"}</dd></div>
          <div><dt>Thiết bị</dt><dd>{selected.user_agent ? deviceLabel(selected.user_agent) : "Không ghi nhận"}</dd></div>
        </dl>
        {detailLines(selected.detail).length > 0 && <section className="sa-detail-extra"><h3>Thông tin bổ sung</h3>
          <dl>{detailLines(selected.detail).map((line) => <div key={line.label}><dt>{line.label}</dt><dd>{line.value}</dd></div>)}</dl></section>}
        <section className="sa-detail-extra"><h3>Kỹ thuật</h3><dl>
          <div><dt>Mã nhật ký</dt><dd className="sa-mono">#{selected.id}</dd></div>
          <div><dt>Mã hành động</dt><dd className="sa-mono">{selected.action}</dd></div>
          {selected.target_id && <div><dt>Mã đối tượng</dt><dd className="sa-mono">{selected.target_id}</dd></div>}
          {selected.user_agent && <div><dt>Trình duyệt</dt><dd className="sa-mono sa-wrap">{selected.user_agent}</dd></div>}
        </dl></section>
        <Link className="sa-detail-close" href={href({ view: null })} scroll={false}>Đóng</Link>
      </aside>}
    </div>
  </main>;
}
