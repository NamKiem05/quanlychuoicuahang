import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { actionLabels, type ActionKind, type ActivityEntry } from "@/lib/staff-activity";
import { formatPrice } from "../data";
import { loadStaffActivity } from "./activity-data";
import "./staff-activity.css";
import AccountAvatar from "@/components/ui/account-avatar";
import DayNav from "@/components/ui/day-nav";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";

export const metadata: Metadata = { title: "Hoạt động nhân viên | GrowDesk" };

const dayTitle = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const hourOf = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Ho_Chi_Minh" });
const maxShown = 300;

/** Green: finished or paid. Red: refused, cancelled, refunded. Every other step stays grey. */
const tones: Partial<Record<ActionKind, string>> = {
  completed: "done", paid: "done", rejected: "refuse", cancelled: "refuse", cancellation_approved: "refuse", refund: "refuse",
};
const icons: Record<ActionKind, string> = {
  confirmed: "M5 12.5l4.5 4.5L19 7.5",
  preparing: "M12 21c-4 0-7-3-7-7 0-3 2-5 3-7 1 2 2 3 3 3 0-3 1-5 3-7 1 3 5 6 5 11 0 4-3 7-7 7z",
  ready: "M4 17h16 M6 17a6 6 0 0 1 12 0 M12 8V6 M10 6h4",
  out_for_delivery: "M2 6h11v10H2z M13 10h4l3 3v3h-7 M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  completed: "M2 12.5l4.5 4.5L16 7.5 M11 16l1 1 9.5-9.5",
  rejected: "M6 6l12 12 M18 6L6 18",
  cancelled: "M6 6l12 12 M18 6L6 18",
  cancellation_approved: "M6 6l12 12 M18 6L6 18",
  cancellation_declined: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  paid: "M3 6h18v12H3z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 9v.01 M18 15v.01",
  payment: "M3 6h18v12H3z M3 10h18",
  refund: "M9 14L4 9l5-5 M4 9h11a5 5 0 0 1 0 10h-3",
};

function ActionIcon({ kind }: { kind: ActionKind }) {
  return <span className="sa-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={icons[kind]} /></svg></span>;
}

/** Timeline rows grouped by hour (Vietnam time), newest hour first. */
function byHour(entries: ActivityEntry[]) {
  const groups: { hour: string; entries: ActivityEntry[] }[] = [];
  for (const entry of entries) {
    const hour = hourOf.format(new Date(entry.at));
    const last = groups.at(-1);
    if (last?.hour === hour) last.entries.push(entry);
    else groups.push({ hour, entries: [entry] });
  }
  return groups;
}

type Search = { date?: string; staff?: string };

export default async function StaffActivityPage({ searchParams }: { searchParams: Promise<Search> }) {
  const query = await searchParams;
  const result = await loadStaffActivity(query.date);
  if (result.status === "no-store") redirect("/dashboard");
  if (result.status === "forbidden") {
    return <main className="admin-content ui-page"><section className="ui-card"><div className="ui-empty"><b>Chỉ chủ quán xem được hoạt động nhân viên</b><p>Trang này cho biết từng người đã xử lý đơn nào và thu bao nhiêu tiền.</p><Link className="ui-btn" href="/dashboard">Về tổng quan</Link></div></section></main>;
  }
  const { day } = result;
  const title = dayTitle.format(new Date(`${day.day}T12:00:00+07:00`)).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN"));
  const href = (params: { staff: string | null }) => {
    const search = new URLSearchParams();
    if (day.day !== day.today) search.set("date", day.day);
    if (params.staff) search.set("staff", params.staff);
    const text = search.toString();
    return `/dashboard/staff-activity${text ? `?${text}` : ""}`;
  };
  const people = result.status === "ok" ? result.activity.people : [];
  // Only a person of this day's list can be picked: anything else in the URL shows everyone.
  const picked = people.find((person) => person.id === query.staff) ?? null;

  const head = (
    <header className="ui-page-head">
      <div>
        <h1>Hoạt động nhân viên</h1>
        <p className="ui-page-meta">{title}{day.day === day.today ? " (hôm nay)" : ""}</p>
      </div>
      <div className="ui-page-actions">
        <DayNav action="/dashboard/staff-activity" day={day} label="Ngày xem" hidden={picked ? { staff: picked.id } : undefined} />
      </div>
    </header>
  );

  if (result.status !== "ok") {
    return <main className="admin-content ui-page sa-page">{head}<p className="ui-alert ui-alert-danger" role="alert">{result.status === "too-many"
      ? "Ngày này có hơn 5.000 thao tác, vượt giới hạn của trang. Hãy liên hệ hỗ trợ."
      : "Chưa tải được hoạt động nhân viên. Vui lòng tải lại trang."}</p></main>;
  }
  const { totals } = result.activity;
  if (!people.length) {
    return <main className="admin-content ui-page sa-page">{head}<section className="ui-card"><div className="ui-empty">
      <b>Chưa có hoạt động nào trong ngày</b>
      <p>Khi nhân viên xác nhận, làm món, hoàn tất hay thu tiền một đơn, thao tác sẽ hiện ở đây kèm tên người làm.</p>
    </div></section></main>;
  }

  const entries = result.activity.entries.filter((entry) => !picked || entry.actorId === picked.id);
  const personOf = new Map(people.map((person) => [person.id, person]));
  const initial = (name: string) => name.charAt(0).toLocaleUpperCase("vi-VN");

  return (
    <main className="admin-content ui-page sa-page">
      {head}
      <section className="ui-stats" aria-label="Tổng kết trong ngày">
        <StatCard label="Thao tác" value={totals.actions.toLocaleString("vi-VN")} note="xác nhận, làm món, thu tiền…" />
        <StatCard label="Đơn được xử lý" value={totals.orders.toLocaleString("vi-VN")} note="mỗi đơn tính một lần" />
        <StatCard label="Nhân viên đã thu" value={formatPrice(totals.collected.amount)} note={`${totals.collected.count} lần thu tiền tại quán`} />
        <StatCard label="Người làm việc" value={totals.people} note="có ít nhất một thao tác" />
      </section>

      <div className="sa-layout">
        <aside className="ui-card sa-people" aria-label="Nhân viên">
          <header className="ui-card-head"><h2>Nhân viên</h2><span>Bấm để xem riêng</span></header>
          <Link className="sa-person" href={href({ staff: null })} aria-current={!picked ? "true" : undefined}>
            <span className="ui-avatar" data-tone="muted" aria-hidden="true"><SidebarIcon name="accounts" /></span>
            <span className="sa-person-name"><b>Tất cả mọi người</b><small>{totals.actions} thao tác</small></span>
          </Link>
          {people.map((person) => (
            <Link key={person.id} className="sa-person" href={href({ staff: picked?.id === person.id ? null : person.id })} aria-current={picked?.id === person.id ? "true" : undefined} >
              <AccountAvatar className="ui-avatar" initial={initial(person.name)} url={person.avatarUrl ?? null} />
              <span className="sa-person-name"><b>{person.name}</b><small>{person.former ? "Không còn trong quán" : person.role} · {person.orders} đơn · lần cuối {clock.format(new Date(person.lastAt))}</small></span>
              <span className="sa-person-count">{person.actions}<span className="sr-only"> thao tác</span></span>
              <dl className="sa-person-stats">
                <div><dt>Xác nhận</dt><dd>{person.confirmed}</dd></div>
                <div><dt>Làm xong</dt><dd>{person.cooked}</dd></div>
                <div><dt>Hoàn tất</dt><dd>{person.completed}</dd></div>
                <div data-warn={person.refused > 0 || undefined}><dt>Từ chối</dt><dd>{person.refused}</dd></div>
              </dl>
              {(person.collected.count > 0 || person.refunded.count > 0) && <span className="sa-person-money">
                {person.collected.count > 0 && <span>Đã thu <b>{formatPrice(person.collected.amount)}</b> · {person.collected.count} đơn</span>}
                {person.refunded.count > 0 && <span className="is-refund">Đã hoàn <b>{formatPrice(person.refunded.amount)}</b></span>}
              </span>}
            </Link>
          ))}
        </aside>

        <section className="ui-card sa-timeline-panel" aria-labelledby="sa-timeline-title" data-single={picked ? "" : undefined}>
          <header className="ui-card-head">
            <h2 id="sa-timeline-title">{picked ? `Thao tác của ${picked.name}` : "Dòng thời gian"}</h2>
            <span>{entries.length.toLocaleString("vi-VN")} thao tác · mới nhất trước</span>
          </header>
          {byHour(entries.slice(0, maxShown)).map((group) => (
            <div className="sa-hour" key={group.hour}>
              <h3><span>{group.hour}:00</span><small>{group.entries.length} thao tác</small></h3>
              <ol className="sa-timeline">
                {group.entries.map((entry) => {
                  const person = personOf.get(entry.actorId);
                  return <li key={entry.id} data-tone={tones[entry.kind]}>
                    <Link href={`/dashboard/orders/${entry.orderId}`} title="Xem chi tiết đơn">
                      <time dateTime={entry.at}>{clock.format(new Date(entry.at))}</time>
                      <ActionIcon kind={entry.kind} />
                      <span className="sa-line">
                        <b>{actionLabels[entry.kind]}</b>
                        <span className="sa-code">{entry.code ?? "đơn đã xóa"}</span>
                        {entry.place && <span className="ui-badge">{entry.place}</span>}
                      </span>
                      {!picked && person && <span className="sa-who"><span>{person.name}</span></span>}
                      <span className="sa-amount">{entry.amount ? `${entry.kind === "refund" ? "−" : "+"}${formatPrice(entry.amount)}` : ""}</span>
                    </Link>
                  </li>;
                })}
              </ol>
            </div>
          ))}
          {entries.length > maxShown && <p className="ui-note">Đang hiện {maxShown} thao tác mới nhất. Chọn một nhân viên bên trái để xem riêng của người đó.</p>}
        </section>
      </div>
    </main>
  );
}
