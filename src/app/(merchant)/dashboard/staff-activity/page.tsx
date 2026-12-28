import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { actionLabels, ordersOfDay, type ActionKind, type MemberActivity } from "@/lib/staff-activity";
import { formatPrice } from "../data";
import { loadStaffActivity } from "./activity-data";
import "./staff-activity.css";
import AccountAvatar from "@/components/ui/account-avatar";
import DayNav from "@/components/ui/day-nav";
import StatCard from "@/components/ui/stat-card";

export const metadata: Metadata = { title: "Hoạt động nhân viên | GrowDesk" };

const dayTitle = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const maxShown = 100;

/** Green: finished or paid. Red: refused, cancelled, refunded. Every other step stays grey. */
const tones: Partial<Record<ActionKind, string>> = {
  completed: "done", paid: "done", rejected: "refuse", cancelled: "refuse", cancellation_approved: "refuse", refund: "refuse",
};
const roleOf = (person: MemberActivity) => (person.former ? "Không còn trong quán" : person.role);

/** A figure of the member table; zero is dimmed, so what somebody did stands out. */
function Count({ label, value, warn = false }: { label: string; value: number; warn?: boolean }) {
  return <td className={`ui-num${value ? warn ? " sa-warn" : "" : " sa-zero"}`} data-label={label}>{value.toLocaleString("vi-VN")}</td>;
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

  const orders = ordersOfDay(result.activity.entries.filter((entry) => !picked || entry.actorId === picked.id));
  const personOf = new Map(people.map((person) => [person.id, person]));
  const initial = (name: string) => name.charAt(0).toLocaleUpperCase("vi-VN");

  return (
    <main className="admin-content ui-page sa-page">
      {head}
      <section className="ui-stats" aria-label="Tổng kết trong ngày">
        <StatCard label="Thao tác" value={totals.actions.toLocaleString("vi-VN")} note="xác nhận, làm món, thu tiền" />
        <StatCard label="Đơn được xử lý" value={totals.orders.toLocaleString("vi-VN")} note="mỗi đơn tính một lần" />
        <StatCard label="Nhân viên đã thu" value={formatPrice(totals.collected.amount)} note={`${totals.collected.count} lần thu tiền tại quán`} />
        <StatCard label="Người làm việc" value={totals.people} note="có ít nhất một thao tác" />
      </section>

      <section className="ui-card sa-people-card" aria-labelledby="sa-people-title">
        <header className="ui-card-head"><h2 id="sa-people-title">Nhân viên</h2>{picked ? <Link href={href({ staff: null })}>Xem tất cả mọi người</Link> : <span>Bấm vào tên để xem riêng</span>}</header>
        <div className="ui-table-wrap"><table className="ui-table sa-people">
          <thead><tr>
            <th scope="col">Nhân viên</th><th scope="col" className="ui-num">Đơn</th><th scope="col" className="ui-num">Xác nhận</th><th scope="col" className="ui-num">Làm xong</th>
            <th scope="col" className="ui-num">Hoàn tất</th><th scope="col" className="ui-num">Từ chối, hủy</th><th scope="col" className="ui-num">Lần cuối</th><th scope="col" className="ui-num">Đã thu</th>
          </tr></thead>
          <tbody>{people.map((person) => (
            <tr key={person.id} data-picked={picked?.id === person.id || undefined}>
              <td className="sa-person"><div>
                <AccountAvatar className="ui-avatar" initial={initial(person.name)} url={person.avatarUrl ?? null} />
                <div><Link href={href({ staff: picked?.id === person.id ? null : person.id })} aria-current={picked?.id === person.id ? "true" : undefined}>{person.name}</Link><small>{roleOf(person)}</small></div>
              </div></td>
              <Count label="Đơn" value={person.orders} />
              <Count label="Xác nhận" value={person.confirmed} />
              <Count label="Làm xong" value={person.cooked} />
              <Count label="Hoàn tất" value={person.completed} />
              <Count label="Từ chối, hủy" value={person.refused} warn />
              <td className="ui-num" data-label="Lần cuối">{clock.format(new Date(person.lastAt))}</td>
              <td className="ui-num sa-money" data-label="Đã thu">{person.collected.count > 0 ? <b>{formatPrice(person.collected.amount)}</b> : <span className="sa-zero">0</span>}
                {person.refunded.count > 0 && <small className="is-refund">Đã hoàn {formatPrice(person.refunded.amount)}</small>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>

      <section className="ui-card sa-orders-card" aria-labelledby="sa-orders-title">
        <header className="ui-card-head">
          <h2 id="sa-orders-title">{picked ? `Đơn ${picked.name} đã xử lý` : "Từng đơn, ai làm gì"}</h2>
          <span>{orders.length.toLocaleString("vi-VN")} đơn, mới nhất trước</span>
        </header>
        <ol className="sa-orders">
          {orders.slice(0, maxShown).map((order) => (
            <li key={order.orderId}>
              <div className="sa-order">
                {order.code ? <Link className="ui-link" href={`/dashboard/orders/${order.orderId}`}>{order.code}</Link> : <span>Đơn đã xóa</span>}
                {order.place && <small>{order.place}</small>}
              </div>
              <div className="sa-turns">
                {order.turns.map((turn) => {
                  const person = personOf.get(turn.actorId);
                  return <div className="sa-turn" key={turn.steps[0].id}>
                    {!picked && person && <span className="sa-who"><b>{person.name}</b><small>{roleOf(person)}</small></span>}
                    <ul>{turn.steps.map((step) => <li key={step.id} data-tone={tones[step.kind]}>{actionLabels[step.kind]} <time dateTime={step.at}>{clock.format(new Date(step.at))}</time></li>)}</ul>
                  </div>;
                })}
              </div>
              <div className="sa-amount">
                {order.collected > 0 && <span>+{formatPrice(order.collected)}</span>}
                {order.refunded > 0 && <span className="is-refund">−{formatPrice(order.refunded)}</span>}
              </div>
            </li>
          ))}
        </ol>
        {orders.length > maxShown && <p className="ui-note">Đang hiện {maxShown} đơn mới nhất. Bấm vào tên một nhân viên ở trên để xem riêng của người đó.</p>}
      </section>
    </main>
  );
}
