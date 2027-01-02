import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import Toast from "@/components/ui/toast";
import { changeRatio, formatPercent, formatVnd, marginPercent, periodLabel, periodQuery, previousPeriod, profitFigures, readPeriod, seriesWithProfit, statementLines, type Period, type StatementLine } from "@/lib/finance";
import { financeErrorText, financeFailure, loadSummary, requireFinancePage } from "../finance-data";
import { FinanceHeader, FinanceNotice, Money, PeriodFilter, ownerOnlyNotice } from "../finance-ui";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import MoneyInput from "@/components/finance/money-input";
import { recordRefund, repairLedger } from "./actions";
import RefundDialog from "./refund-dialog";
import type { ReportKind } from "./report-data";
import { refundReceiptUrls } from "@/lib/refund-receipt";
import { RefundReceiptField } from "../../refunds/refund-receipt-form";
import "../../refunds/refunds.css";

export const metadata: Metadata = { title: "Báo cáo tài chính | GrowDesk" };

const reportsPath = "/dashboard/finance/reports";
const exportsList: { kind: ReportKind; title: string; text: string }[] = [
  { kind: "summary", title: "Lợi nhuận tổng hợp", text: "Từ doanh thu đến lợi nhuận ròng" },
  { kind: "daily", title: "Theo thời gian", text: "Doanh thu, giá vốn, lợi nhuận từng ngày" },
  { kind: "expenses", title: "Chi phí", text: "Từng khoản chi trong kỳ" },
  { kind: "dishes", title: "Theo món", text: "Số lượng, giá vốn, lợi nhuận từng món" },
];

type Search = { period?: string; from?: string; to?: string; message?: string; code?: string; count?: string; check?: string };
type Refund = { id: string; order_code: string; order_total_vnd: number; amount_vnd: number; reason: string; created_at: string; created_by_name: string | null; receipt_path: string | null };
type Reconcile = { checked: number; fixed: number; queued: number; mismatches: { order_code: string; expected: number; recorded: number }[] };

function messageFor(query: Search): { text: string; tone: "success" | "error" } | null {
  const code = String(query.code ?? "").slice(0, 40);
  const texts: Record<string, [string, "success" | "error"]> = {
    "refund-saved": [`Đã ghi nhận hoàn tiền cho đơn ${code}. Doanh thu đã được trừ vào hôm nay.`, "success"],
    "refund-duplicate": ["Khoản hoàn tiền này đã được ghi nhận trước đó.", "success"],
    "refund-code": ["Hãy nhập mã đơn.", "error"],
    "refund-amount": ["Số tiền hoàn chưa hợp lệ.", "error"],
    "refund-reason": ["Lý do hoàn tiền cần từ 3 đến 250 ký tự.", "error"],
    "refund-not-found": ["Không tìm thấy đơn này trong quán.", "error"],
    "refund-too-much": ["Tổng tiền hoàn vượt quá số tiền khách đã trả cho đơn.", "error"],
    "refund-not-completed": ["Chỉ ghi nhận hoàn tiền cho đơn đã hoàn tất và đã thanh toán. Đơn đã hủy hoàn tiền ở trang Hoàn tiền.", "error"],
    "refund-receipt": ["Cần ảnh biên lai chuyển khoản để ghi nhận hoàn tiền. Hãy chọn lại ảnh và thử lại.", "error"],
    "refund-failed": ["Chưa ghi nhận được hoàn tiền. Hãy thử lại.", "error"],
    repaired: [`Đã ghi lại ${Number.parseInt(query.count ?? "0", 10) || 0} đơn lệch.`, "success"],
    "reconcile-range": ["Đối soát tối đa 93 ngày mỗi lần. Hãy chọn khoảng ngắn hơn.", "error"],
    "reconcile-failed": ["Chưa đối soát được. Hãy thử lại.", "error"],
    forbidden: ["Chỉ chủ quán được thực hiện thao tác này.", "error"],
  };
  const found = texts[query.message ?? ""];
  return found ? { text: found[0], tone: found[1] } : null;
}

function PeriodFields({ period }: { period: Period }) {
  return <>
    <input type="hidden" name="period" value={period.preset} />
    {period.preset === "custom" && <><input type="hidden" name="from" value={period.from} /><input type="hidden" name="to" value={period.to} /></>}
  </>;
}

/*
 * The income statement of a period beside the previous one, its days, the Excel/CSV files, refunds after completion and the reconciliation of the ledger with the orders.
 */
export default async function FinanceReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const period = readPeriod(query, new Date());
  const notice = messageFor(query);
  const exportAll = <a className="ui-btn ui-btn-primary" href={`${reportsPath}/export?report=all&format=xlsx&${periodQuery(period)}`} download>Xuất Excel đầy đủ</a>;
  const header = <FinanceHeader title="Báo cáo tài chính" active={reportsPath} period={period} actions={exportAll}
    description="Kết quả kinh doanh của kỳ, từ doanh thu đến lợi nhuận ròng, để lưu trữ hay gửi kế toán." />;

  const checking = query.check === "1" && period.days <= 93;
  const before = previousPeriod(period);
  const [current, earlier, refunds, reconcile] = await Promise.all([
    loadSummary(supabase, store.id, period),
    loadSummary(supabase, store.id, before),
    supabase.rpc("finance_refunds", { p_store: store.id, p_limit: 20 }),
    checking ? supabase.rpc("finance_reconcile", { p_store: store.id, p_from: period.from, p_to: period.to, p_fix: false }) : null,
  ]);
  if (current.status !== "ok") {
    return <main className="admin-content ui-page fi-page">{header}<PeriodFilter period={period} action={reportsPath} /><p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[current.status]}</p></main>;
  }
  const { summary } = current;
  // A previous period without any figure (a new store) would only fill two columns with zeros.
  const previous = earlier.status === "ok" && (earlier.summary.totals.revenue || earlier.summary.totals.cost || earlier.summary.expenses) ? earlier.summary : null;
  const figures = profitFigures(summary);
  const lines = statementLines(summary, previous);
  const byMonth = summary.bucket === "month";
  // Newest first; days without sales or expenses would only make the table longer.
  const days = seriesWithProfit(summary.series).filter((point) => point.orders || point.revenue || point.cost || point.expenses).reverse();
  const refundList = (refunds.data ?? []) as Refund[];
  const receiptUrls = await refundReceiptUrls(supabase, refundList.map((row) => row.receipt_path));
  const check = reconcile && !reconcile.error ? reconcile.data as Reconcile : null;

  return (
    <main className="admin-content ui-page fi-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <PeriodFilter period={period} action={reportsPath} />

      {summary.totals.uncosted > 0 && (
        <p className="ui-alert ui-alert-warning" role="status">
          <span>{summary.totals.uncosted.toLocaleString("vi-VN")} phần món đã bán chưa có giá vốn, nên lợi nhuận dưới đây đang cao hơn thực tế.</span>
          <Link href="/dashboard/stock/recipes?filter=missing">Ghi công thức cho món</Link>
        </p>
      )}

      <div className="fi-grid">
        <section className="ui-card" aria-labelledby="fi-report-summary">
          <div className="ui-card-head"><h2 id="fi-report-summary">Kết quả kinh doanh</h2></div>
          <p className="fi-report-lead"><Conclusion figures={figures} /></p>
          <table className="fi-report">
            <thead>
              <tr>
                <th scope="col">Khoản mục</th>
                <th scope="col">Kỳ này</th>
                <th scope="col" className="is-extra">% doanh thu</th>
                {previous && <th scope="col" className="is-extra">Kỳ trước</th>}
                {previous && <th scope="col">Thay đổi</th>}
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.key} data-kind={line.kind}>
                  <th scope="row">{line.label}</th>
                  <td><Money value={line.value} /></td>
                  <td className="is-extra">{formatPercent(marginPercent(line.value, figures.revenue))}</td>
                  {line.previous !== null && <td className="is-extra"><Money value={line.previous} /></td>}
                  {line.previous !== null && <td><Change line={line} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="ui-note fi-report-foot">
            {previous ? <>Kỳ trước: {periodLabel(before)}. </> : earlier.status === "ok" ? <>Kỳ trước ({periodLabel(before)}) chưa có số liệu để so sánh. </> : <>Chưa tải được số liệu kỳ trước để so sánh. </>}
            Doanh thu tính theo ngày đơn hoàn tất và đã thanh toán (giờ Việt Nam); hoàn tiền tính vào ngày ghi nhận.
            {summary.totals.sponsored > 0 && <> Doanh thu đã gồm {formatVnd(summary.totals.sponsored)} giảm giá do GrowDesk tài trợ.</>}
          </p>
        </section>

        <div className="fi-stack">
          <section className="ui-card" aria-labelledby="fi-report-files">
            <div className="ui-card-head"><h2 id="fi-report-files">Tải từng báo cáo</h2></div>
            <ul className="fi-exports">
              {exportsList.map(({ kind, title, text }) => (
                <li key={kind}>
                  <span><b>{title}</b><small>{text}</small></span>
                  {(["xlsx", "csv"] as const).map((format) => (
                    <a key={format} className="ui-btn ui-btn-sm" href={`${reportsPath}/export?report=${kind}&format=${format}&${periodQuery(period)}`} download
                      aria-label={`Tải ${title} dạng ${format === "xlsx" ? "Excel" : "CSV"}`}>{format === "xlsx" ? "Excel" : "CSV"}</a>
                  ))}
                </li>
              ))}
            </ul>
          </section>

          <section className="ui-card" aria-labelledby="fi-reconcile">
            <div className="ui-card-head"><h2 id="fi-reconcile">Đối soát số liệu</h2></div>
            <p className="ui-note">So sổ doanh thu với các đơn đặt trong kỳ để chắc chắn không đơn nào bị sót hay ghi trùng.</p>
            {period.days > 93 ? <p className="ui-note">Mỗi lần đối soát tối đa 93 ngày, kỳ đang chọn dài {period.days} ngày. Hãy chọn kỳ ngắn hơn.</p>
              : !checking ? <Link className="ui-btn" href={`${reportsPath}?${periodQuery(period)}&check=1#fi-reconcile`}>Đối soát kỳ này</Link>
              : !check ? <p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[financeFailure(reconcile?.error ?? null)]}</p>
              : check.mismatches.length === 0 && Number(check.queued) === 0 ? (
                <p className="ui-alert ui-alert-success" role="status">Khớp. Đã kiểm tra {Number(check.checked).toLocaleString("vi-VN")} đơn đặt trong kỳ, kể cả đơn hủy và đơn chưa xong.</p>
              ) : (
                <div className="ui-alert ui-alert-warning" role="status">
                  <span>{check.mismatches.length} đơn lệch giữa đơn hàng và sổ doanh thu{Number(check.queued) ? `, ${check.queued} đơn đang chờ ghi lại` : ""}: {check.mismatches.slice(0, 10).map((row) => row.order_code).join(", ")}{check.mismatches.length > 10 ? "…" : ""}</span>
                  <form action={repairLedger}><PeriodFields period={period} /><ConfirmSubmit className="ui-btn" message="Ghi lại các đơn lệch theo trạng thái hiện tại của đơn?">Ghi lại các đơn lệch</ConfirmSubmit></form>
                </div>
              )}
          </section>
        </div>
      </div>

      <section className="ui-card" aria-labelledby="fi-days">
        <div className="ui-card-head"><h2 id="fi-days">{byMonth ? "Chi tiết theo tháng" : "Chi tiết theo ngày"}</h2></div>
        {days.length ? (
          <div className="ui-table-wrap fi-days" tabIndex={0} role="region" aria-labelledby="fi-days"><table className="ui-table">
            <thead><tr><th>{byMonth ? "Tháng" : "Ngày"}</th><th className="ui-num">Số đơn</th><th className="ui-num">Doanh thu</th><th className="ui-num">Giá vốn</th><th className="ui-num">Lợi nhuận gộp</th><th className="ui-num">Chi phí vận hành</th><th className="ui-num">Lợi nhuận ròng</th></tr></thead>
            <tbody>{days.map((point) => (
              <tr key={point.date}>
                <td className="is-nowrap">{byMonth ? point.date.slice(0, 7).split("-").reverse().join("/") : periodLabel({ from: point.date, to: point.date })}</td>
                <td className="ui-num">{point.orders.toLocaleString("vi-VN")}</td>
                <td className="ui-num"><Money value={point.revenue} /></td>
                <td className="ui-num"><Money value={point.cost} /></td>
                <td className="ui-num"><Money value={point.grossProfit} /></td>
                <td className="ui-num"><Money value={point.expenses} /></td>
                <td className="ui-num"><b><Money value={point.netProfit} /></b></td>
              </tr>
            ))}</tbody>
            <tfoot><tr>
              <th scope="row">Cả kỳ</th>
              <td className="ui-num">{figures.orders.toLocaleString("vi-VN")}</td>
              <td className="ui-num"><Money value={figures.revenue} /></td>
              <td className="ui-num"><Money value={figures.cost} /></td>
              <td className="ui-num"><Money value={figures.grossProfit} /></td>
              <td className="ui-num"><Money value={figures.expenses} /></td>
              <td className="ui-num"><Money value={figures.netProfit} /></td>
            </tr></tfoot>
          </table></div>
        ) : <p className="ui-note">Kỳ này chưa có đơn hoàn tất hay khoản chi nào. Hãy chọn khoảng thời gian khác.</p>}
      </section>

      <section className="ui-card" aria-labelledby="fi-refunds">
        <div className="ui-card-head fi-refund-head">
          <div>
            <h2 id="fi-refunds">Hoàn tiền sau khi đơn hoàn tất</h2>
            <p>Ghi lại khi quán đã trả tiền cho khách, toàn bộ hoặc một phần. Danh sách gồm 20 khoản gần nhất, không theo kỳ đang chọn.</p>
          </div>
          <RefundDialog action={recordRefund} storeId={store.id}>
            <PeriodFields period={period} />
            <input type="hidden" name="key" value={randomUUID()} />
            <div className="fi-fields fi-refund-fields">
              <label className="ui-field"><span>Mã đơn</span><input className="ui-input" name="order_code" required maxLength={40} placeholder="Ví dụ: GD8K2P" autoComplete="off" /></label>
              <label className="ui-field"><span>Số tiền hoàn</span><MoneyInput name="amount" defaultValue={null} required /></label>
              <label className="ui-field is-wide"><span>Lý do</span><input className="ui-input" name="reason" required minLength={3} maxLength={250} placeholder="Ví dụ: giao thiếu 1 phần trà đào" /></label>
              <div className="is-wide"><RefundReceiptField /></div>
            </div>
            <div className="ui-form-actions fi-form-foot"><ConfirmSubmit className="ui-btn ui-btn-primary" message="Ghi nhận khoản hoàn tiền này? Thao tác không sửa được; nếu nhầm, hãy liên hệ hỗ trợ.">Ghi nhận hoàn tiền</ConfirmSubmit></div>
          </RefundDialog>
        </div>
        {refunds.error ? <p className="ui-alert ui-alert-danger" role="alert">{financeErrorText[financeFailure(refunds.error)]}</p> : refundList.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Thời gian</th><th>Đơn</th><th className="ui-num">Tổng đơn</th><th className="ui-num">Đã hoàn</th><th>Lý do</th><th>Người ghi</th><th>Biên lai</th></tr></thead>
            <tbody>{refundList.map((row) => (
              <tr key={row.id}>
                <td className="is-nowrap">{new Date(row.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</td>
                <td className="is-nowrap"><b>{row.order_code}</b></td>
                <td className="ui-num"><Money value={Number(row.order_total_vnd)} /></td>
                <td className="ui-num"><Money value={Number(row.amount_vnd)} /></td>
                <td className="is-text">{row.reason}</td>
                <td><small>{row.created_by_name ?? "—"}</small></td>
                <td>{row.receipt_path && receiptUrls.get(row.receipt_path)
                  ? <a className="ui-link" href={receiptUrls.get(row.receipt_path)} target="_blank" rel="noopener noreferrer">Xem ảnh</a>
                  : <small>{row.receipt_path ? "Chưa tải được" : "Không có (ghi trước 27/12)"}</small>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="ui-note">Chưa có khoản hoàn tiền nào.</p>}
      </section>
    </main>
  );
}

/** The period in one sentence. */
function Conclusion({ figures }: { figures: ReturnType<typeof profitFigures> }) {
  const { netProfit, netMargin, orders, revenue, expenses, cost } = figures;
  if (!revenue && !expenses && !cost) return <>Kỳ này chưa có doanh thu hay chi phí.</>;
  const from = orders ? <> từ {orders.toLocaleString("vi-VN")} đơn hợp lệ</> : null;
  if (netProfit === 0) return <>Quán <b>hòa vốn</b>{from}.</>;
  return <>Quán {netProfit > 0 ? "lãi" : "lỗ"} khoảng <b>{formatVnd(Math.abs(netProfit))}</b>{from}{netMargin !== null && netProfit > 0 ? <>, bằng {formatPercent(netMargin)} doanh thu</> : null}.</>;
}

/** Change from the previous period, of the size of the amount (a cost of -20.000 after -10.000 rose 100%). */
function Change({ line }: { line: StatementLine }) {
  const cost = line.kind === "group" || line.kind === "item";
  const value = cost ? Math.abs(line.value) : line.value;
  const previous = cost ? Math.abs(line.previous ?? 0) : line.previous ?? 0;
  const change = changeRatio(value, previous);
  if (change === null) return <span className="fi-change">{value === 0 ? "—" : "Mới"}</span>;
  if (change === 0) return <span className="fi-change">0%</span>;
  const tone = line.good === "none" ? undefined : change > 0 ? "up" : "down";
  const size = Math.abs(change) > 9.99 ? "> 999%" : `${(Math.abs(change) * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;
  return <span className="fi-change" data-tone={tone}>{change > 0 ? "Tăng" : "Giảm"} {size}</span>;
}
