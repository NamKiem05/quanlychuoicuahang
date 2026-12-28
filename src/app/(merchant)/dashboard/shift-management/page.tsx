import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import { cashDifference, maxRangeDays, shiftDuration, shiftRange, totalsByPerson } from "@/lib/cash-shift";
import { formatPrice, requireDashboardPage } from "../data";
import DifferenceBadge from "../cash-shift/difference-badge";
import { dateTime, handedOver, readShifts, ShiftTable, type Shift } from "../cash-shift/shift-records";
import { OwnerCloseDialog, ReceiveButton, type Filters } from "./owner-shift-actions";
import { requireCashShiftsPlan } from "../cash-shift/shift-gate";
import "../cash-shift/cash-shift.css";
import "./shift-management.css";

export const metadata: Metadata = { title: "Quản lý ca | GrowDesk" };

const messages: Record<string, { text: string; variant: "success" | "error" | "warning" }> = {
  "shift-manage-closed": { text: "Đã chốt hộ ca và ghi nhận bạn đã nhận tiền.", variant: "success" },
  "shift-manage-received": { text: "Đã ghi nhận bạn nhận tiền nộp của ca.", variant: "success" },
  "shift-manage-reason": { text: "Cần ghi lý do chốt hộ, và lý do chi nếu có chi tiền.", variant: "error" },
  "shift-manage-amount-invalid": { text: "Số tiền chưa hợp lệ. Nhập số tiền nguyên, ví dụ 1.250.000.", variant: "error" },
  "shift-manage-spent-too-much": { text: "Tiền chi lớn hơn tiền mặt của ca.", variant: "error" },
  "shift-manage-already-closed": { text: "Ca này vừa được chốt trước đó.", variant: "warning" },
  "shift-manage-already-received": { text: "Tiền của ca này đã được xác nhận nhận trước đó.", variant: "warning" },
  "shift-manage-not-found": { text: "Không tìm thấy ca này trong cửa hàng của bạn.", variant: "error" },
  "shift-manage-owner-required": { text: "Chỉ chủ quán mới quản lý được ca.", variant: "error" },
  "shift-manage-migration": { text: "Cần chạy migration 202612060009_owner_shift_management.sql trước.", variant: "error" },
  "shift-manage-failed": { text: "Chưa thực hiện được. Hãy thử lại.", variant: "error" },
};
const onlyOptions = { "": "Tất cả", short: "Chỉ ca thiếu tiền", mismatch: "Ca có chênh lệch" } as const;
type Search = { message?: string; from?: string; to?: string; staff?: string; only?: string };
type Summary = { cash_vnd: number; transfer_vnd: number; unrecorded_vnd: number; expected_cash_vnd: number };

/*
 * Shift management for the owner: who is in a shift now (and closing it for them when they forgot),
 * the cash still to hand over (confirm receiving it), and the history with filters and totals per
 * member. Owner only: the page checks it, and the database functions and RLS check it again.
 */
export default async function ShiftManagementPage({ searchParams }: { searchParams: Promise<Search> }) {
  const [{ supabase, store, membership }, query] = await Promise.all([requireDashboardPage("/dashboard/shift-management"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  await requireCashShiftsPlan(supabase, store.id);
  if (membership.role !== "owner") {
    return <main className="admin-content ui-page cs-page"><section className="ui-card"><div className="ui-empty"><b>Chỉ chủ quán quản lý được ca</b><p>Trang này cho biết ai đang trong ca, ai chưa nộp tiền và kết quả đối soát của cả quán.</p><Link className="ui-btn" href="/dashboard/cash-shift">Về Đối soát ca</Link></div></section></main>;
  }
  const notice = messages[query.message ?? ""];
  const range = shiftRange(query.from, query.to, new Date());

  const staffList = await supabase.rpc("owner_store_staff_list", { target_store: store.id }).range(0, 999);
  const members = ((staffList.error ? [] : staffList.data) as { user_id: string; role: string; email: string | null; display_name: string | null }[])
    .map((row) => ({ id: row.user_id, name: row.display_name?.trim() || row.email || "Thành viên", owner: row.role === "owner" }));
  const nameOf = (id: string | null) => members.find((member) => member.id === id)?.name ?? "Người đã rời quán";
  const staff = members.some((member) => member.id === query.staff) ? query.staff! : "";
  const only = query.only === "short" || query.only === "mismatch" ? query.only : "";
  const filters: Filters = { from: range.from, to: range.to, staff, only };

  const [openResult, waitingResult, historyResult] = await Promise.all([
    readShifts(supabase, store.id, (q) => q.is("closed_at", null).order("opened_at")),
    readShifts(supabase, store.id, (q) => q.not("closed_at", "is", null).is("received_at", null).order("closed_at", { ascending: false }).limit(100)),
    readShifts(supabase, store.id, (q) => {
      const closed = q.not("closed_at", "is", null).gte("closed_at", range.start).lt("closed_at", range.end);
      return (staff ? closed.eq("user_id", staff) : closed).order("closed_at", { ascending: false }).limit(500);
    }),
  ]);
  if (openResult.error || historyResult.error) {
    return <main className="admin-content ui-page cs-page"><Header /><p className="ui-alert ui-alert-danger" role="alert">Chưa tải được ca làm việc. Vui lòng tải lại trang.</p></main>;
  }
  // Before 202612060009 there is no receipt: waiting shifts and closing on behalf are not available.
  const receipts = openResult.columns === "receipt" && !waitingResult.error;
  const open = openResult.data;
  const waiting = receipts ? waitingResult.data : [];
  const summaries = await Promise.all(open.map((shift) => supabase.rpc("store_cash_shift_summary", { p_shift: shift.id })));
  const summaryOf = new Map(open.map((shift, index) => [shift.id, (summaries[index].error ? null : summaries[index].data) as Summary | null]));

  const mismatched = (shift: Shift) => cashDifference(Number(shift.expected_cash_vnd), Number(shift.counted_cash_vnd));
  const history = historyResult.data.filter((shift) => only === "" || (only === "short" ? mismatched(shift).kind === "short" : mismatched(shift).kind !== "match"));
  const people = totalsByPerson(historyResult.data);
  const shortTotal = people.reduce((sum, person) => sum + person.short, 0);
  const overTotal = people.reduce((sum, person) => sum + person.over, 0);
  const waitingTotal = waiting.reduce((sum, shift) => sum + handedOver(shift), 0);
  const now = new Date().toISOString();

  return (
    <main className="admin-content ui-page cs-page sm-page">
      <Header />
      <Toast message={notice?.text} variant={notice?.variant ?? "success"} />
      {!receipts && <p className="ui-alert ui-alert-warning">Chạy migration <code>202612060009_owner_shift_management.sql</code> để chốt hộ ca và xác nhận nhận tiền.</p>}

      <section className="ui-stats" aria-label="Tình hình ca">
        <StatCard label="Đang trong ca" value={open.length} note="người" />
        <StatCard isKey label="Chờ nộp tiền" value={formatPrice(waitingTotal)} note={`${waiting.length} ca`} />
        <StatCard label="Thừa trong kỳ" value={formatPrice(overTotal)} note={range.from === range.to ? dayLabel(range.from) : `${dayLabel(range.from)} – ${dayLabel(range.to)}`} />
        <StatCard label="Thiếu trong kỳ" value={formatPrice(shortTotal)} tone={shortTotal > 0 ? "danger" : undefined} note={`${historyResult.data.length} ca đã chốt`} />
      </section>

      <div className="sm-grid">
        <section className="ui-card" aria-labelledby="sm-open-title">
          <header className="ui-card-head"><h2 id="sm-open-title">Ca đang mở</h2><span>Số tiền tính đến lúc tải trang</span></header>
          {open.length ? <ul className="sm-list">{open.map((shift) => {
            const summary = summaryOf.get(shift.id);
            const opening = Number(shift.opening_cash_vnd);
            const cash = Number(summary?.cash_vnd ?? 0);
            const name = nameOf(shift.user_id);
            return <li key={shift.id} className="sm-shift">
              <div className="sm-shift-top">
                <Avatar name={name} />
                <div className="sm-who"><b>{name} <span className="ui-badge ui-badge-success">Đang mở</span></b>
                  <small>Từ {dateTime.format(new Date(shift.opened_at))} · {shiftDuration(shift.opened_at, now)}</small></div>
                {receipts && summary && <OwnerCloseDialog shiftId={shift.id} name={name} opening={opening} collected={cash} filters={filters} />}
              </div>
              <dl className="sm-stats">
                <div><dt>Đầu ca</dt><dd>{formatPrice(opening)}</dd></div>
                <div><dt>Tiền mặt thu</dt><dd>{summary ? formatPrice(cash) : "—"}</dd></div>
                <div><dt>Chuyển khoản</dt><dd>{summary ? formatPrice(Number(summary.transfer_vnd)) : "—"}</dd></div>
                <div className="is-total"><dt>Cần có trong két</dt><dd>{summary ? formatPrice(opening + cash) : "—"}</dd></div>
              </dl>
            </li>;
          })}</ul> : <p className="ui-empty">Không ai đang trong ca.</p>}
        </section>

        <section className="ui-card" aria-labelledby="sm-wait-title">
          <header className="ui-card-head"><h2 id="sm-wait-title">Chờ nộp tiền</h2><span>Bấm khi bạn đã cầm tiền</span></header>
          {!receipts ? <p className="ui-empty">Có sau khi chạy migration 202612060009.</p>
            : waiting.length ? <ul className="sm-list">{waiting.map((shift) => {
              const name = nameOf(shift.user_id);
              const difference = mismatched(shift);
              return <li key={shift.id} className="sm-shift">
                <div className="sm-shift-top">
                <Avatar name={name} />
                <div className="sm-who"><b>{name}</b>
                  <small>chốt {dateTime.format(new Date(shift.closed_at!))} · {difference.kind === "match" ? "khớp" : `${difference.kind === "over" ? "thừa" : "thiếu"} ${formatPrice(difference.amount)}`}{shift.note ? ` · ${shift.note}` : ""}</small></div>
                <ReceiveButton shiftId={shift.id} name={name} amount={handedOver(shift)} filters={filters} />
                </div>
              </li>;
            })}</ul> : <p className="ui-empty">Không còn ca nào chờ nộp tiền.</p>}
        </section>
      </div>

      <section className="ui-card" aria-labelledby="sm-history-title">
        <header className="ui-card-head"><div><h2 id="sm-history-title">Lịch sử ca</h2><p>Ca đã chốt trong khoảng ngày đã chọn (tối đa {maxRangeDays} ngày, 500 ca).</p></div></header>
        <form className="sm-filters" method="get">
          <label className="ui-field"><span>Từ ngày</span><input className="ui-input" type="date" name="from" defaultValue={range.from} max={range.today} /></label>
          <label className="ui-field"><span>Đến ngày</span><input className="ui-input" type="date" name="to" defaultValue={range.to} max={range.today} /></label>
          <label className="ui-field"><span>Nhân viên</span><select className="ui-select" name="staff" defaultValue={staff}>
            <option value="">Tất cả</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.name}{member.owner ? " (chủ quán)" : ""}</option>)}
          </select></label>
          <label className="ui-field"><span>Hiển thị</span><select className="ui-select" name="only" defaultValue={only}>
            {Object.entries(onlyOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <button type="submit" className="ui-btn">Lọc</button>
        </form>

        <div className="sm-history">
          <section aria-labelledby="sm-people-title">
            <h3 id="sm-people-title">Tổng theo nhân viên</h3>
            {people.length ? <ul className="sm-people">{people.map((person) => {
              const name = nameOf(person.userId);
              return <li key={person.userId ?? "left"}>
                <Avatar name={name} />
                <div className="sm-person">
                  <b>{name}</b>
                  <small>{person.shifts} ca · tiền mặt {formatPrice(person.cash)} · CK {formatPrice(person.transfer)}</small>
                  <span className="sm-person-tags">
                    {person.short > 0 && <DifferenceBadge kind="short">Thiếu {formatPrice(person.short)}</DifferenceBadge>}
                    {person.over > 0 && <DifferenceBadge kind="over">Thừa {formatPrice(person.over)}</DifferenceBadge>}
                    {!person.short && !person.over && <DifferenceBadge kind="match">Luôn khớp</DifferenceBadge>}
                  </span>
                </div>
              </li>;
            })}</ul> : <p className="ui-empty">Chưa có ca nào.</p>}
          </section>
          <section aria-labelledby="sm-shifts-title">
            <h3 id="sm-shifts-title">Chi tiết từng ca <span>{history.length} ca</span></h3>
            {history.length ? <ShiftTable shifts={history} nameOf={nameOf} /> : <p className="ui-empty">Không có ca nào khớp bộ lọc.</p>}
          </section>
        </div>
      </section>
    </main>
  );
}

/** First letter of the member's last word ("Nguyễn Văn An" → "A"), on a circle. */
function Avatar({ name }: { name: string }) {
  const letter = name.trim().split(/\s+/).at(-1)?.charAt(0).toLocaleUpperCase("vi-VN") || "?";
  return <span className="sm-avatar" aria-hidden="true">{letter}</span>;
}

const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

function Header() {
  return <header className="ui-page-head">
    <div>
      <h1>Quản lý ca</h1>
      <p className="ui-page-meta">Ai đang trong ca, ca nào chưa nộp tiền và kết quả đối soát của cả quán.</p>
    </div>
    <div className="ui-page-actions">
      <Link className="ui-btn" href="/dashboard/shift-management"><SidebarIcon name="refresh" />Làm mới</Link>
    </div>
  </header>;
}
