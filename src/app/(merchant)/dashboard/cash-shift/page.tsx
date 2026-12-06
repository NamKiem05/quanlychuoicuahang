import type { Metadata } from "next";
import type React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import Toast from "@/components/ui/toast";
import { cashDifference, compactMoney, percentChange, shiftDuration } from "@/lib/cash-shift";
import { paymentGroup, paymentKey, paymentMethods } from "@/lib/day-report";
import { formatPrice, requireDashboardPage } from "../data";
import CloseShiftForm from "./close-shift-form";
import { Icon } from "./icons";
import OpenShiftDialog from "./open-shift-dialog";
import { isShiftGatedPage } from "@/lib/cash-shift";
import "./cash-shift.css";

export const metadata: Metadata = { title: "Đối soát ca | GrowDesk" };

const messages: Record<string, { text: string; variant: "success" | "error" | "warning" }> = {
  "cash-shift-opened": { text: "Đã mở ca. Tiền bạn thu từ bây giờ được tính vào ca này.", variant: "success" },
  "cash-shift-closed": { text: "Đã chốt ca và lưu kết quả đối soát.", variant: "success" },
  "cash-shift-amount-invalid": { text: "Số tiền chưa hợp lệ. Kiểm tra lại số đếm, tiền chi và tiền giữ lại.", variant: "error" },
  "cash-shift-spent-reason": { text: "Có chi tiền trong ca thì cần ghi lý do chi.", variant: "error" },
  "cash-shift-spent-too-much": { text: "Tiền chi lớn hơn tiền mặt của ca.", variant: "error" },
  "cash-shift-gap-reason": { text: "Tiền đếm được không khớp số cần có: hãy nhập lý do chênh lệch trước khi chốt ca.", variant: "error" },
  "cash-shift-already-open": { text: "Bạn đang có một ca chưa chốt.", variant: "warning" },
  "cash-shift-already-closed": { text: "Ca này đã được chốt trước đó.", variant: "warning" },
  "cash-shift-not-allowed": { text: "Tài khoản của bạn không thu tiền nên không mở ca được.", variant: "error" },
  "cash-shift-migration": { text: "Cần chạy migration 202612060006_store_cash_shifts.sql trước khi dùng đối soát ca.", variant: "error" },
  "cash-shift-migration-handover": { text: "Cần chạy migration 202612060007_cash_shift_spending_handover.sql trước khi chốt ca.", variant: "error" },
  "cash-shift-failed": { text: "Chưa thực hiện được. Hãy thử lại.", variant: "error" },
};
const dateTime = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const clockSeconds = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const shortDate = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const methodLabels: Record<string, string> = Object.fromEntries(paymentMethods.map((method) => [method.key, method.label]));
const recentLimit = 8;

type Shift = {
  id: string; user_id: string | null; opened_at: string; opening_cash_vnd: number; closed_at: string | null;
  cash_collected_vnd: number | null; cash_orders: number | null; transfer_collected_vnd: number | null; transfer_orders: number | null;
  unrecorded_vnd: number | null; expected_cash_vnd: number | null; counted_cash_vnd: number | null; note: string;
  cash_spent_vnd?: number | null; spent_note?: string; kept_cash_vnd?: number | null;
};
type Summary = { cash_vnd: number; cash_orders: number; transfer_vnd: number; transfer_orders: number; unrecorded_vnd: number; expected_cash_vnd: number };
type Payment = { id: string; public_code: string; payment_method: string; counter_payment_method: string | null; total_vnd: number; status: string; payment_confirmed_at: string };
const baseColumns = "id, user_id, opened_at, opening_cash_vnd, closed_at, cash_collected_vnd, cash_orders, transfer_collected_vnd, transfer_orders, unrecorded_vnd, expected_cash_vnd, counted_cash_vnd, note";
const handoverColumns = `${baseColumns}, cash_spent_vnd, spent_note, kept_cash_vnd`;

/** Shifts with the spending and handover columns (202612060007), or without them before that migration. */
async function readShifts(supabase: SupabaseClient, storeId: string, userId: string | null, limit: number) {
  const build = (columns: string) => {
    const query = supabase.from("store_cash_shifts").select(columns).eq("store_id", storeId);
    return (userId ? query.eq("user_id", userId) : query).order("opened_at", { ascending: false }).limit(limit);
  };
  const full = await build(handoverColumns);
  if (!full.error || full.error.code !== "42703") return { data: (full.data ?? []) as unknown as Shift[], error: full.error, handover: !full.error };
  const base = await build(baseColumns);
  return { data: (base.data ?? []) as unknown as Shift[], error: base.error, handover: false };
}

/*
 * Cash shift reconciliation: the figures of the member's open shift (orders paid, revenue, transfer,
 * expected cash), how it was paid and the latest payments on the left; counting the drawer on the right.
 * The database computes what the drawer should hold. The owner also sees every shift of the store.
 */
export default async function CashShiftPage({ searchParams }: { searchParams: Promise<{ message?: string; shift?: string; next?: string }> }) {
  const [{ supabase, store, membership, userId }, query] = await Promise.all([requireDashboardPage("/dashboard/cash-shift"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  const owner = membership.role === "owner";
  const notice = messages[query.message ?? ""];
  const now = new Date();

  const [ownResult, storeResult, staffList] = await Promise.all([
    readShifts(supabase, store.id, userId, 11),
    owner ? readShifts(supabase, store.id, null, 60) : null,
    owner ? supabase.rpc("owner_store_staff_list", { target_store: store.id }).range(0, 999) : null,
  ]);
  if (ownResult.error) {
    return <main className="admin-content cs-page"><Header open={null} now={now} /><p className="admin-error" role="alert">{ownResult.error.code === "42P01" || ownResult.error.code === "PGRST205"
      ? "Cần chạy migration 202612060006_store_cash_shifts.sql trước khi dùng đối soát ca."
      : "Chưa tải được ca làm việc. Vui lòng tải lại trang."}</p></main>;
  }

  const own = ownResult.data;
  const open = own.find((shift) => !shift.closed_at) ?? null;
  const previous = own.find((shift) => shift.closed_at) ?? null;
  const [summaryResult, paymentsResult] = open ? await Promise.all([
    supabase.rpc("store_cash_shift_summary", { p_shift: open.id }),
    supabase.from("orders").select("id, public_code, payment_method, counter_payment_method, total_vnd, status, payment_confirmed_at")
      .eq("store_id", store.id).eq("payment_confirmed_by", userId).eq("payment_status", "paid").gte("payment_confirmed_at", open.opened_at)
      .order("payment_confirmed_at", { ascending: false }).limit(recentLimit),
  ]) : [null, null];
  const summary = (summaryResult && !summaryResult.error ? summaryResult.data : null) as Summary | null;
  const payments = (paymentsResult && !paymentsResult.error ? paymentsResult.data : []) as Payment[];
  const recentOwn = own.filter((shift) => shift.closed_at).slice(0, 10);
  const justClosed = query.message === "cash-shift-closed" ? own.find((shift) => shift.id === query.shift && shift.closed_at) ?? null : null;

  const people = new Map(((staffList && !staffList.error ? staffList.data : null) as { user_id: string; email: string | null; display_name: string | null }[] | null ?? [])
    .map((row) => [row.user_id, row.display_name?.trim() || row.email || "Thành viên"]));
  const allShifts = storeResult && !storeResult.error ? storeResult.data : [];
  const othersOpen = allShifts.filter((shift) => !shift.closed_at && shift.user_id !== userId);
  const closedShifts = allShifts.filter((shift) => shift.closed_at);
  const shortTotal = closedShifts.reduce((sum, shift) => {
    const difference = cashDifference(Number(shift.expected_cash_vnd), Number(shift.counted_cash_vnd));
    return difference.kind === "short" ? sum + difference.amount : sum;
  }, 0);

  return (
    <main className="admin-content cs-page">
      <Header open={open} now={now} action={open ? null : <OpenShiftDialog
        next={isShiftGatedPage(query.next) ? query.next : undefined}
        autoOpen={isShiftGatedPage(query.next) || query.message === "cash-shift-amount-invalid"} />} />
      <Toast message={notice?.text} variant={notice?.variant ?? "success"} />
      {justClosed && <ResultCard shift={justClosed} />}
      {open && !ownResult.handover && <p className="cs-warning">Chưa chạy migration <code>202612060007_cash_shift_spending_handover.sql</code>: cần chạy trước khi chốt ca.</p>}

      {open ? summary ? <ShiftBoard open={open} summary={summary} previous={previous} payments={payments} /> : <p className="admin-error" role="alert">Chưa tính được tiền của ca. Vui lòng tải lại trang.</p>
        : <>
          <p className="cs-locked-note"><Icon name="clock" /> Bạn chưa mở ca. Bấm <b>Bắt đầu ca</b> ở góc phải để đếm tiền đầu ca và bắt đầu nhận tiền.</p>
          {/* A preview of the shift board, dimmed and out of reach (inert) until a shift is opened. */}
          <div className="cs-locked" inert><ShiftBoard open={null} summary={emptySummary} previous={null} payments={[]} /></div>
        </>}

      {owner && <section className="cs-card cs-history" aria-labelledby="cs-store-title">
        <header className="cs-card-head">
          <h2 id="cs-store-title" className="cs-card-title"><Icon name="list" /> Ca của cả quán</h2>
          <p>60 ca gần nhất · chỉ chủ quán thấy phần này.{shortTotal > 0 && <> Tổng tiền thiếu: <b className="cs-short">{formatPrice(shortTotal)}</b>.</>}</p>
        </header>
        {othersOpen.length > 0 && <ul className="cs-open-list">{othersOpen.map((shift) => {
          const name = shift.user_id ? people.get(shift.user_id) : null;
          return <li key={shift.id}><span className="cs-live"><span aria-hidden="true" /> Đang mở</span><b>{name ?? "Người đã rời quán"}</b><small>từ {dateTime.format(new Date(shift.opened_at))} · đầu ca {formatPrice(Number(shift.opening_cash_vnd))}</small></li>;
        })}</ul>}
        {closedShifts.length ? <ShiftTable shifts={closedShifts} nameOf={(id) => (id && people.get(id)) || "Người đã rời quán"} /> : <p className="cs-empty">Chưa có ca nào được chốt.</p>}
      </section>}

      {!owner && <section className="cs-card cs-history" aria-labelledby="cs-mine-title">
        <header className="cs-card-head"><h2 id="cs-mine-title" className="cs-card-title"><Icon name="list" /> Các ca gần đây của bạn</h2><p>10 ca đã chốt gần nhất.</p></header>
        {recentOwn.length ? <ShiftTable shifts={recentOwn} /> : <p className="cs-empty">Bạn chưa chốt ca nào.</p>}
      </section>}
    </main>
  );
}

function Header({ open, now, action }: { open: Shift | null; now: Date; action?: React.ReactNode }) {
  return <header className="cs-head">
    <div>
      <h1>Đối soát ca &amp; Đếm tiền</h1>
      <p>Kiểm tra doanh thu và đếm tiền thực tế trong ca làm việc</p>
    </div>
    <div className="cs-head-actions">
      <span className="cs-chip"><Icon name="clock" />{open ? `Ca từ ${clock.format(new Date(open.opened_at))} · ${shiftDuration(open.opened_at, now.toISOString())}` : `Hôm nay (${shortDate.format(now)})`}</span>
      {action ?? <Link className="cs-refresh" href="/dashboard/cash-shift"><Icon name="refresh" /> Làm mới</Link>}
    </div>
  </header>;
}

function Trend({ value }: { value: number | null }) {
  if (value === null) return null;
  return <span className="cs-trend" data-down={value < 0 || undefined} title="So với ca trước của bạn">{value < 0 ? "↓" : "↑"} {value > 0 ? "+" : ""}{value}%</span>;
}

const emptySummary: Summary = { cash_vnd: 0, cash_orders: 0, transfer_vnd: 0, transfer_orders: 0, unrecorded_vnd: 0, expected_cash_vnd: 0 };

/**
 * KPIs, payment mix and latest payments of the open shift, with the counting card on the right.
 * Without a shift (open null) it is an empty preview, shown dimmed and inert.
 */
function ShiftBoard({ open, summary, previous, payments }: { open: Shift | null; summary: Summary; previous: Shift | null; payments: Payment[] }) {
  const cash = Number(summary.cash_vnd), transfer = Number(summary.transfer_vnd), unrecorded = Number(summary.unrecorded_vnd);
  const revenue = cash + transfer + unrecorded;
  const orders = Number(summary.cash_orders) + Number(summary.transfer_orders);
  const opening = Number(open?.opening_cash_vnd ?? 0);
  const share = (part: number) => revenue > 0 ? Math.round(part * 100 / revenue) : 0;
  const previousRevenue = previous ? Number(previous.cash_collected_vnd) + Number(previous.transfer_collected_vnd) + Number(previous.unrecorded_vnd ?? 0) : null;
  const previousOrders = previous ? Number(previous.cash_orders) + Number(previous.transfer_orders) : null;

  return <>
    <section className="cs-kpis" aria-label="Số liệu ca đang mở">
      <article className="cs-kpi" data-tone="blue"><span className="cs-kpi-icon"><Icon name="bag" /></span><div><small>Đơn đã thu</small><p><b>{orders}</b><Trend value={percentChange(orders, previousOrders)} /></p></div></article>
      <article className="cs-kpi" data-tone="green"><span className="cs-kpi-icon"><Icon name="coins" /></span><div><small>Doanh thu ca</small><p><b>{formatPrice(revenue)}</b><Trend value={percentChange(revenue, previousRevenue)} /></p></div></article>
      <article className="cs-kpi" data-tone="violet"><span className="cs-kpi-icon"><Icon name="card" /></span><div><small>Chuyển khoản</small><p><b>{formatPrice(transfer)}</b><em>{share(transfer)}%</em></p></div></article>
      <article className="cs-kpi is-cash" data-tone="mint"><span className="cs-kpi-icon"><Icon name="cash" /></span><div><small>Tiền mặt (dự kiến)</small><p><b>{formatPrice(opening + cash)}</b><em>{share(cash)}%</em></p><small>gồm {formatPrice(opening)} đầu ca</small></div></article>
    </section>
    {unrecorded > 0 && <p className="cs-warning">Có {formatPrice(unrecorded)} tiền bàn chưa ghi cách trả (tiền mặt hay chuyển khoản), nên không được tính vào két.</p>}

    <div className="cs-board">
      <div className="cs-col">
        <PaymentMix cash={cash} transfer={transfer} unrecorded={unrecorded} caption="Doanh thu ca" />

        <section className="cs-card" aria-labelledby="cs-recent-title">
          <header className="cs-card-row"><h2 id="cs-recent-title" className="cs-card-title"><Icon name="list" /> Giao dịch gần nhất</h2><small>{orders} đơn trong ca</small></header>
          {payments.length ? <div className="cs-table-wrap"><table className="cs-recent">
            <thead><tr><th scope="col">Thời gian</th><th scope="col">Đơn · phương thức</th><th scope="col" className="is-num">Số tiền</th><th scope="col">Trạng thái</th></tr></thead>
            <tbody>{payments.map((payment) => {
              const key = paymentKey(payment);
              const cancelled = payment.status === "cancelled" || payment.status === "rejected";
              return <tr key={payment.id}>
                <td className="cs-time"><b>{clockSeconds.format(new Date(payment.payment_confirmed_at))}</b> {shortDate.format(new Date(payment.payment_confirmed_at))}</td>
                <td><span className={`cs-method is-${paymentGroup(key)}`} aria-hidden="true" /><span className="cs-code">{payment.public_code}</span> <small>{methodLabels[key] ?? key}</small></td>
                <td className="is-num">{formatPrice(Number(payment.total_vnd))}</td>
                <td><span className="cs-status-pill" data-cancelled={cancelled || undefined}>{cancelled ? "Đã hủy" : "Đã thu"}</span></td>
              </tr>;
            })}</tbody>
          </table></div> : <p className="cs-empty">Chưa thu đơn nào trong ca này.</p>}
        </section>
      </div>
      <CloseShiftForm shiftId={open?.id ?? ""} opening={opening} collected={cash} />
    </div>
  </>;
}

/** Donut of the money of a shift by payment type (cash, transfer, table bills without a recorded method). */
function PaymentMix({ cash, transfer, unrecorded, caption }: { cash: number; transfer: number; unrecorded: number; caption: string }) {
  const revenue = cash + transfer + unrecorded;
  const share = (part: number) => revenue > 0 ? Math.round(part * 100 / revenue) : 0;
  const slices = [
    { key: "transfer", label: "Chuyển khoản", amount: transfer },
    { key: "cash", label: "Tiền mặt", amount: cash },
    ...(unrecorded > 0 ? [{ key: "unrecorded", label: "Tại bàn · chưa ghi cách trả", amount: unrecorded }] : []),
  ];
  let offset = 0;
  return <section className="cs-card" aria-label={`Cơ cấu thanh toán · ${caption}`}>
    <h2 className="cs-card-title"><Icon name="chart" /> Cơ cấu thanh toán</h2>
    <div className="cs-mix">
      <div className="cs-donut" role="img" aria-label={slices.map((slice) => `${slice.label} ${share(slice.amount)}%`).join(", ")}>
        <svg viewBox="0 0 42 42" aria-hidden="true">
          <circle className="cs-donut-track" cx="21" cy="21" r="15.915" />
          {revenue > 0 && slices.filter((slice) => slice.amount > 0).map((slice) => {
            const length = slice.amount * 100 / revenue;
            const circle = <circle key={slice.key} className={`cs-donut-slice is-${slice.key}`} cx="21" cy="21" r="15.915" strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={25 - offset} />;
            offset += length;
            return circle;
          })}
        </svg>
        <p><b>{compactMoney(revenue)}</b><small>{caption}</small></p>
      </div>
      <div>
        <ul className="cs-legend">{slices.map((slice) => <li key={slice.key}>
          <span className={`cs-dot is-${slice.key}`} aria-hidden="true" /><span>{slice.label}</span><b>{formatPrice(slice.amount)}</b><small>{share(slice.amount)}%</small>
        </li>)}</ul>
        {revenue === 0 && <p className="cs-mix-empty">Chưa có giao dịch nào được thu.</p>}
      </div>
    </div>
  </section>;
}

function DifferenceTag({ expected, counted }: { expected: number; counted: number }) {
  const difference = cashDifference(expected, counted);
  return <span className="cs-diff" data-kind={difference.kind}>
    {difference.kind === "match" ? "Khớp" : `${difference.kind === "over" ? "Thừa" : "Thiếu"} ${formatPrice(difference.amount)}`}
  </span>;
}

function ResultCard({ shift }: { shift: Shift }) {
  const kept = shift.kept_cash_vnd ?? null;
  return <section className="cs-card cs-result" aria-label="Kết quả ca vừa chốt">
    <h2 className="cs-card-title">Kết quả ca vừa chốt</h2>
    <dl className="cs-figures">
      <div><dt>Cần có trong két</dt><dd>{formatPrice(Number(shift.expected_cash_vnd))}</dd></div>
      <div><dt>Đếm được</dt><dd>{formatPrice(Number(shift.counted_cash_vnd))}</dd></div>
      <div className="is-expected"><dt>Chênh lệch</dt><dd><DifferenceTag expected={Number(shift.expected_cash_vnd)} counted={Number(shift.counted_cash_vnd)} /></dd></div>
      {kept !== null && <div><dt>Giữ lại cho ca sau</dt><dd>{formatPrice(Number(kept))}</dd><small>nộp quỹ {formatPrice(Number(shift.counted_cash_vnd) - Number(kept))}</small></div>}
    </dl>
  </section>;
}

function ShiftTable({ shifts, nameOf }: { shifts: Shift[]; nameOf?: (id: string | null) => string }) {
  return <div className="cs-table-wrap"><table className="cs-table">
    <thead><tr>
      {nameOf && <th scope="col">Người</th>}
      <th scope="col">Ca</th><th scope="col" className="is-num">Đầu ca</th><th scope="col" className="is-num">Tiền mặt thu</th>
      <th scope="col" className="is-num">Chi</th><th scope="col" className="is-num">Cần có</th><th scope="col" className="is-num">Đếm được</th>
      <th scope="col">Chênh lệch</th><th scope="col" className="is-num">Giữ lại / nộp</th>
    </tr></thead>
    <tbody>{shifts.map((shift) => <tr key={shift.id}>
      {nameOf && <td className="cs-person">{nameOf(shift.user_id)}</td>}
      <td><span className="cs-when">{dateTime.format(new Date(shift.opened_at))} → {clock.format(new Date(shift.closed_at!))}</span><small>{shiftDuration(shift.opened_at, shift.closed_at!)}{shift.note ? ` · ${shift.note}` : ""}</small></td>
      <td className="is-num">{formatPrice(Number(shift.opening_cash_vnd))}</td>
      <td className="is-num">{formatPrice(Number(shift.cash_collected_vnd))}<small>{shift.cash_orders} đơn</small></td>
      <td className="is-num">{shift.cash_spent_vnd ? <>{formatPrice(Number(shift.cash_spent_vnd))}<small title={shift.spent_note}>{shift.spent_note}</small></> : "—"}</td>
      <td className="is-num">{formatPrice(Number(shift.expected_cash_vnd))}</td>
      <td className="is-num"><b>{formatPrice(Number(shift.counted_cash_vnd))}</b></td>
      <td><DifferenceTag expected={Number(shift.expected_cash_vnd)} counted={Number(shift.counted_cash_vnd)} /></td>
      <td className="is-num">{shift.kept_cash_vnd !== null && shift.kept_cash_vnd !== undefined ? <>{formatPrice(Number(shift.kept_cash_vnd))}<small>nộp {formatPrice(Number(shift.counted_cash_vnd) - Number(shift.kept_cash_vnd))}</small></> : "—"}</td>
    </tr>)}</tbody>
  </table></div>;
}
