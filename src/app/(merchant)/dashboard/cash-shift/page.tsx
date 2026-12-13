import type { Metadata } from "next";
import type React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import Toast from "@/components/ui/toast";
import { compactMoney, percentChange, shiftDuration } from "@/lib/cash-shift";
import { paymentGroup, paymentKey, paymentMethods } from "@/lib/day-report";
import { formatPrice, requireDashboardPage } from "../data";
import CloseShiftForm from "./close-shift-form";
import { Icon } from "./icons";
import OpenShiftDialog from "./open-shift-dialog";
import { clock, DifferenceTag, handedOver, readShifts, ReceiptTag, ShiftTable, type Shift } from "./shift-records";
import { isShiftGatedPage } from "@/lib/cash-shift";
import { requireCashShiftsPlan } from "./shift-gate";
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
const clockSeconds = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const shortDate = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const methodLabels: Record<string, string> = Object.fromEntries(paymentMethods.map((method) => [method.key, method.label]));
const recentLimit = 8;

type Summary = { cash_vnd: number; cash_orders: number; transfer_vnd: number; transfer_orders: number; unrecorded_vnd: number; expected_cash_vnd: number };
type Payment = { id: string; public_code: string; payment_method: string; counter_payment_method: string | null; total_vnd: number; status: string; payment_confirmed_at: string };
/*
 * Cash shift reconciliation: the figures of the member's open shift (orders paid, revenue, transfer,
 * expected cash), how it was paid and the latest payments on the left; counting the drawer on the right.
 * The database computes what the drawer should hold. The owner manages every shift on /dashboard/shift-management.
 */
export default async function CashShiftPage({ searchParams }: { searchParams: Promise<{ message?: string; shift?: string; next?: string }> }) {
  const [{ supabase, store, membership, userId }, query] = await Promise.all([requireDashboardPage("/dashboard/cash-shift"), searchParams]);
  if (!store || !membership) redirect("/dashboard");
  await requireCashShiftsPlan(supabase, store.id);
  const owner = membership.role === "owner";
  const notice = messages[query.message ?? ""];
  const now = new Date();

  const ownResult = await readShifts(supabase, store.id, (query) => query.eq("user_id", userId).order("opened_at", { ascending: false }).limit(11));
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

  return (
    <main className="admin-content cs-page">
      <Header open={open} now={now} action={open ? null : <OpenShiftDialog
        next={isShiftGatedPage(query.next) ? query.next : undefined}
        autoOpen={isShiftGatedPage(query.next) || query.message === "cash-shift-amount-invalid"} />} />
      <Toast message={notice?.text} variant={notice?.variant ?? "success"} />
      {justClosed && <ResultCard shift={justClosed} />}
      {open && ownResult.columns === "base" && <p className="cs-warning">Chưa chạy migration <code>202612060007_cash_shift_spending_handover.sql</code>: cần chạy trước khi chốt ca.</p>}

      {open ? summary ? <ShiftBoard open={open} summary={summary} previous={previous} payments={payments} /> : <p className="admin-error" role="alert">Chưa tính được tiền của ca. Vui lòng tải lại trang.</p>
        : <>
          <p className="cs-locked-note"><Icon name="clock" /><span>Bạn chưa mở ca. Bấm <b>Bắt đầu ca</b> ở góc phải để đếm tiền đầu ca và bắt đầu nhận tiền.</span></p>
          {/* A preview of the shift board, dimmed and out of reach (inert) until a shift is opened. */}
          <div className="cs-locked" inert><ShiftBoard open={null} summary={emptySummary} previous={null} payments={[]} /></div>
        </>}

      <section className="cs-card cs-history" aria-labelledby="cs-mine-title">
        <header className="cs-card-head"><h2 id="cs-mine-title" className="cs-card-title"><Icon name="list" /> Các ca gần đây của bạn</h2>
          <p>10 ca đã chốt gần nhất.{owner && <> Ca của cả quán, chốt hộ và nhận tiền nộp: <Link href="/dashboard/shift-management">Quản lý ca →</Link></>}</p></header>
        {recentOwn.length ? <ShiftTable shifts={recentOwn} /> : <p className="cs-empty">Bạn chưa chốt ca nào.</p>}
      </section>
    </main>
  );
}

function Header({ open, now, action }: { open: Shift | null; now: Date; action?: React.ReactNode }) {
  return <header className="cs-head">
    <div>
      <h1>Đối soát ca &amp; Đếm tiền</h1>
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

function ResultCard({ shift }: { shift: Shift }) {
  return <section className="cs-card cs-result" aria-label="Kết quả ca vừa chốt">
    <h2 className="cs-card-title">Kết quả ca vừa chốt</h2>
    <dl className="cs-figures">
      <div><dt>Cần có trong két</dt><dd>{formatPrice(Number(shift.expected_cash_vnd))}</dd></div>
      <div><dt>Đếm được</dt><dd>{formatPrice(Number(shift.counted_cash_vnd))}</dd></div>
      <div className="is-expected"><dt>Chênh lệch</dt><dd><DifferenceTag expected={Number(shift.expected_cash_vnd)} counted={Number(shift.counted_cash_vnd)} /></dd></div>
      <div><dt>Nộp chủ quán</dt><dd>{formatPrice(handedOver(shift))}</dd><small><ReceiptTag shift={shift} /></small></div>
    </dl>
  </section>;
}
