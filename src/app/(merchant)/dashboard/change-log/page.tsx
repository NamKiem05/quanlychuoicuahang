import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AccountAvatar from "@/components/ui/account-avatar";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { uploadedAvatarUrl } from "@/lib/avatar/url";
import {
  ownerChangeGroups, ownerChangeLines, ownerChangeTone, ownerChangeVerb, ownerTableLabels, type OwnerChangeGroup,
} from "@/lib/store-change-log";
import { getMerchantContext } from "../data";
import { Pager } from "../finance/finance-ui";
import "./change-log.css";

export const metadata: Metadata = { title: "Lịch sử thay đổi | GrowDesk" };

type Search = { group?: string; staff?: string; period?: string; page?: string };
type Row = {
  id: number; occurred_at: string; table_name: string; operation: string; subject: string | null;
  actor_id: string | null; actor_kind: "member" | "former" | "platform" | "system"; actor_name: string | null;
  actor_avatar: string | null; changes: Record<string, unknown> | null; total: number;
};
type Member = { user_id: string; email: string | null; display_name: string | null };

const pageSize = 30;
const periods = { "7": "7 ngày", "30": "30 ngày", "180": "180 ngày" } as const;
type Period = keyof typeof periods;
const dayTitle = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Start of the chosen period (the log keeps 180 days). Outside the component: reads the clock. */
function sinceFor(period: Period) {
  return new Date(Date.now() - Number(period) * 86_400_000).toISOString();
}

function actorLabel(row: Row) {
  if (row.actor_kind === "system") return "Hệ thống";
  if (row.actor_kind === "platform") return "Nhân viên GrowDesk";
  return row.actor_name || "Tài khoản đã xóa";
}

/** Entries grouped by Vietnam day, newest first. */
function byDay(rows: Row[]) {
  const groups: { key: string; title: string; rows: Row[] }[] = [];
  for (const row of rows) {
    const date = new Date(row.occurred_at);
    const key = dayKey.format(date);
    const last = groups.at(-1);
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, title: dayTitle.format(date).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN")), rows: [row] });
  }
  return groups;
}

/**
 * Store data change history (owner only): who changed dish prices, promotion codes, the receiving
 * bank account, store settings or staff, from public.data_change_log through owner_data_changes,
 * which checks the caller owns the store of the session.
 */
export default async function ChangeLogPage({ searchParams }: { searchParams: Promise<Search> }) {
  const [{ supabase, store, membership }, query] = await Promise.all([getMerchantContext(), searchParams]);
  if (!store) redirect("/dashboard");
  if (membership?.role !== "owner") {
    return <main className="admin-content ui-page"><section className="ui-card"><div className="ui-empty"><b>Chỉ chủ quán xem được lịch sử thay đổi</b>
      <p>Trang này cho biết ai đã sửa giá món, mã khuyến mãi, tài khoản nhận tiền, thông tin quán và nhân viên.</p>
      <Link className="ui-btn" href="/dashboard">Về tổng quan</Link></div></section></main>;
  }

  const group = (Object.hasOwn(ownerChangeGroups, query.group ?? "") ? query.group ?? "" : "") as OwnerChangeGroup;
  const period: Period = query.period && Object.hasOwn(periods, query.period) ? query.period as Period : "30";
  const staff = query.staff && uuidPattern.test(query.staff) ? query.staff : null;
  const page = Math.max(1, Math.min(1000, Number.parseInt(query.page ?? "1", 10) || 1));

  const [log, staffList] = await Promise.all([
    supabase.rpc("owner_data_changes", {
      p_store: store.id, p_group: group || null, p_actor: staff, p_since: sinceFor(period),
      p_offset: (page - 1) * pageSize, p_limit: pageSize,
    }),
    supabase.rpc("owner_store_staff_list", { target_store: store.id }).range(0, 999),
  ]);
  const rows = (log.data ?? []) as Row[];
  const total = Number(rows[0]?.total ?? 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const members = (staffList.error ? [] : staffList.data ?? []) as Member[];

  const href = (next: Partial<Record<keyof Search, string | null>>) => {
    const values: Record<string, string | null | undefined> = { group: group || null, staff, period: period === "30" ? null : period, page: null, ...next };
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) if (value) search.set(key, value);
    const text = search.toString();
    return `/dashboard/change-log${text ? `?${text}` : ""}`;
  };

  return (
    <main className="admin-content ui-page cl-page">
      <header className="ui-page-head">
        <div>
          <h1>Lịch sử thay đổi</h1>
          <p className="ui-page-meta">Ai đã sửa món và giá, mã khuyến mãi, tài khoản nhận tiền, thông tin quán và nhân viên. Lưu 180 ngày.</p>
        </div>
      </header>

      <nav className="ui-segmented" aria-label="Loại thay đổi">
        {(Object.entries(ownerChangeGroups) as [OwnerChangeGroup, string][]).map(([key, label]) => (
          <Link key={key || "all"} href={href({ group: key || null })} aria-current={group === key ? "page" : undefined}>{label}</Link>
        ))}
      </nav>

      <form className="cl-filters" method="get" action="/dashboard/change-log">
        {group && <input type="hidden" name="group" value={group} />}
        <label className="ui-field"><span>Người thực hiện</span>
          <select className="ui-select" name="staff" defaultValue={staff ?? ""}>
            <option value="">Tất cả mọi người</option>
            {members.map((member) => <option key={member.user_id} value={member.user_id}>{member.display_name || member.email || "Thành viên"}</option>)}
          </select>
        </label>
        <label className="ui-field"><span>Thời gian</span>
          <select className="ui-select" name="period" defaultValue={period}>
            {(Object.entries(periods) as [Period, string][]).map(([key, label]) => <option key={key} value={key}>{label} gần đây</option>)}
          </select>
        </label>
        <button type="submit" className="ui-btn">Lọc</button>
        {(staff || period !== "30") && <Link className="ui-link" href={href({ staff: null, period: null })}>Xóa lọc</Link>}
      </form>

      {log.error ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được lịch sử thay đổi. Vui lòng tải lại trang.</p>
        : rows.length === 0 ? (
          <section className="ui-card"><div className="ui-empty">
            {group || staff || period !== "180" ? <><b>Không có thay đổi nào khớp bộ lọc</b>
              <Link className="ui-btn ui-btn-sm" href="/dashboard/change-log?period=180">Xem mọi thay đổi trong 180 ngày</Link></>
              : <><b>Chưa có thay đổi nào</b><p>Khi bạn hoặc nhân viên sửa món, giá, mã khuyến mãi, tài khoản nhận tiền, thông tin quán hay nhân viên, thay đổi sẽ hiện ở đây kèm tên người sửa.</p></>}
          </div></section>
        ) : (
          <>
            {byDay(rows).map((day) => (
              <section className="ui-card cl-day" key={day.key} aria-label={day.title}>
                <div className="ui-card-head"><h2>{day.title}</h2></div>
                <ol className="cl-list">
                  {day.rows.map((row) => {
                    const lines = ownerChangeLines(row.table_name, row.operation, row.changes);
                    const name = actorLabel(row);
                    const tone = ownerChangeTone(row.table_name, row.changes ?? {});
                    return (
                      <li key={row.id} className="cl-entry">
                        {row.actor_kind === "member"
                          ? <AccountAvatar className="ui-avatar" initial={name.charAt(0).toLocaleUpperCase("vi-VN")} url={uploadedAvatarUrl(row.actor_avatar)} />
                          : <span className="ui-avatar" data-tone="muted" aria-hidden="true">{row.actor_kind === "system" ? <SidebarIcon name="settings" /> : name.charAt(0).toLocaleUpperCase("vi-VN")}</span>}
                        <div className="cl-body">
                          <p className="cl-title">
                            {row.actor_id && row.actor_kind === "member"
                              ? <Link href={href({ staff: row.actor_id })}><b>{name}</b></Link> : <b>{name}</b>}
                            {row.actor_kind === "former" && <em> (đã rời quán)</em>}
                            {" "}{ownerChangeVerb(row.table_name, row.operation).toLocaleLowerCase("vi-VN")}{" "}
                            {(ownerTableLabels[row.table_name] ?? row.table_name).toLocaleLowerCase("vi-VN")}
                            {row.subject && <> <strong>{row.subject}</strong></>}
                            {tone === "sensitive" && <> <span className="ui-badge ui-badge-warning">Cần để ý</span></>}
                          </p>
                          <time dateTime={row.occurred_at}>{clock.format(new Date(row.occurred_at))}</time>
                          {lines.length > 0 && (
                            <ul className="cl-lines">
                              {lines.slice(0, 8).map((line) => (
                                <li key={line.label}><span className="cl-label">{line.label}</span>
                                  <span className="cl-value">{line.from !== null && <><s>{line.from}</s><SidebarIcon name="arrowRight" /><span className="sr-only">thành</span></>}<b>{line.to}</b></span></li>
                              ))}
                              {lines.length > 8 && <li className="cl-more">và {lines.length - 8} mục khác</li>}
                            </ul>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
            <Pager page={page} pages={pages} total={total} unit="thay đổi" href={(next) => href({ page: next > 1 ? String(next) : null })} />
          </>
        )}
    </main>
  );
}
