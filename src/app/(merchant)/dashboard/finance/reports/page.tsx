import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import Toast from "@/components/ui/toast";
import { periodQuery, readPeriod, type Period } from "@/lib/finance";
import { financeErrorText, financeFailure, requireFinancePage } from "../finance-data";
import { FinanceHeader, FinanceNotice, Money, PeriodFilter, ownerOnlyNotice } from "../finance-ui";
import ConfirmButton from "../confirm-button";
import { MoneyInput } from "../expenses/expense-form";
import { recordRefund, repairLedger } from "./actions";
import { loadFinanceReport, reportKinds, type ReportKind } from "./report-data";
import { refundReceiptUrls } from "@/lib/refund-receipt";
import RefundReceiptForm, { RefundReceiptField } from "../../refunds/refund-receipt-form";
import "../../refunds/refunds.css";

export const metadata: Metadata = { title: "Báo cáo tài chính | GrowDesk" };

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
 * Finance reports of a period (revenue, expenses, cost of goods, profit, by dish) with Excel/CSV
 * export, refunds after completion and the reconciliation of the ledger with the orders.
 */
export default async function FinanceReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireFinancePage();
  if (access.status !== "ok") return <FinanceNotice {...ownerOnlyNotice} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const period = readPeriod(query, new Date());
  const notice = messageFor(query);
  const exportAll = <a className="fi-button" href={`/dashboard/finance/reports/export?report=all&format=xls&${periodQuery(period)}`} download>Xuất Excel đầy đủ</a>;
  const header = <FinanceHeader title="Báo cáo tài chính" active="/dashboard/finance/reports" period={period} actions={exportAll}
    description="Doanh thu, chi phí, giá vốn và lợi nhuận của kỳ, xuất ra Excel hoặc CSV để lưu trữ hay gửi kế toán." />;

  const checking = query.check === "1" && period.days <= 93;
  const [report, refunds, reconcile] = await Promise.all([
    loadFinanceReport(supabase, store.id, store.name, period, ["summary"]),
    supabase.rpc("finance_refunds", { p_store: store.id, p_limit: 20 }),
    checking ? supabase.rpc("finance_reconcile", { p_store: store.id, p_from: period.from, p_to: period.to, p_fix: false }) : null,
  ]);
  if (report.status !== "ok") {
    return <main className="admin-content fi-page">{header}<p className="admin-error" role="alert">{report.status === "too-many" ? financeErrorText.error : financeErrorText[report.status]}</p></main>;
  }
  const summaryRows = report.tables.summary!.rows.slice(2, -1);
  const refundList = (refunds.data ?? []) as Refund[];
  const receiptUrls = await refundReceiptUrls(supabase, refundList.map((row) => row.receipt_path));
  const check = reconcile && !reconcile.error ? reconcile.data as Reconcile : null;

  return (
    <main className="admin-content fi-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <PeriodFilter period={period} action="/dashboard/finance/reports" />

      <div className="fi-grid">
        <section className="fi-card" aria-labelledby="fi-report-summary">
          <h2 className="fi-card-title" id="fi-report-summary">Báo cáo lợi nhuận</h2>
          <dl className="fi-statement">
            {summaryRows.map(([label, value]) => (
              <div key={String(label)} className={/^(Doanh thu ghi nhận|Lợi nhuận)/.test(String(label)) ? "is-total" : undefined}>
                <dt>{String(label).replace(/ \((VND|%)\)$/, "")}</dt>
                <dd>{typeof value === "number" && String(label).endsWith("(VND)") ? <Money value={value} />
                  : typeof value === "number" && String(label).endsWith("(%)") ? `${value.toLocaleString("vi-VN")}%`
                  : typeof value === "number" ? value.toLocaleString("vi-VN") : value || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="fi-card" aria-labelledby="fi-report-files">
          <h2 className="fi-card-title" id="fi-report-files">Xuất báo cáo</h2>
          <ul className="fi-exports">
            {(Object.entries(reportKinds) as [ReportKind, string][]).map(([kind, label]) => (
              <li key={kind}>
                <span>{label}</span>
                <a className="fi-link" href={`/dashboard/finance/reports/export?report=${kind}&format=xls&${periodQuery(period)}`} download>Excel</a>
                <a className="fi-link" href={`/dashboard/finance/reports/export?report=${kind}&format=csv&${periodQuery(period)}`} download>CSV</a>
              </li>
            ))}
          </ul>
          <p className="fi-note">Báo cáo giá vốn nằm trong báo cáo theo món (giá vốn từng món đã bán). File Excel đầy đủ gồm cả bốn báo cáo, mỗi báo cáo một trang tính.</p>
        </section>
      </div>

      <section className="fi-card" aria-labelledby="fi-refunds">
        <h2 className="fi-card-title" id="fi-refunds">Hoàn tiền sau khi đơn hoàn tất</h2>
        <p className="fi-note">Dùng khi quán đã trả lại tiền cho khách (toàn bộ hoặc một phần) cho một đơn đã hoàn tất. Đây là ghi sổ: GrowDesk không chuyển tiền. Doanh thu bị trừ vào ngày ghi nhận; giá vốn giữ nguyên vì món đã làm.</p>
        <RefundReceiptForm action={recordRefund} storeId={store.id} className="fi-refund-form">
          <PeriodFields period={period} />
          <input type="hidden" name="key" value={randomUUID()} />
          <label className="fi-field"><span>Mã đơn</span><input name="order_code" required maxLength={40} placeholder="Ví dụ: GD8K2P" autoComplete="off" /></label>
          <label className="fi-field"><span>Số tiền hoàn</span><MoneyInput name="amount" defaultValue={null} required /></label>
          <label className="fi-field is-wide"><span>Lý do</span><input name="reason" required minLength={3} maxLength={250} placeholder="Ví dụ: giao thiếu 1 phần trà đào" /></label>
          <div className="fi-field is-receipt"><RefundReceiptField /></div>
          <div className="fi-form-actions"><ConfirmButton className="fi-button" message="Ghi nhận khoản hoàn tiền này? Thao tác không sửa được; nếu nhầm, hãy liên hệ hỗ trợ.">Ghi nhận hoàn tiền</ConfirmButton></div>
        </RefundReceiptForm>
        {refundList.length ? (
          <div className="fi-table-wrap"><table className="fi-table">
            <thead><tr><th>Thời gian</th><th>Đơn</th><th className="is-num">Tổng đơn</th><th className="is-num">Đã hoàn</th><th>Lý do</th><th>Người ghi</th><th>Biên lai</th></tr></thead>
            <tbody>{refundList.map((row) => (
              <tr key={row.id}>
                <td className="is-nowrap">{new Date(row.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</td>
                <td><b>{row.order_code}</b></td>
                <td className="is-num"><Money value={Number(row.order_total_vnd)} /></td>
                <td className="is-num"><Money value={Number(row.amount_vnd)} /></td>
                <td className="is-text">{row.reason}</td>
                <td><small>{row.created_by_name ?? "—"}</small></td>
                <td>{row.receipt_path && receiptUrls.get(row.receipt_path)
                  ? <a className="fi-link" href={receiptUrls.get(row.receipt_path)} target="_blank" rel="noopener noreferrer">Xem ảnh</a>
                  : <small>{row.receipt_path ? "Chưa tải được" : "Không có (ghi trước 27/12)"}</small>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="fi-note">Chưa có khoản hoàn tiền nào.</p>}
      </section>

      <section className="fi-card" aria-labelledby="fi-reconcile">
        <h2 className="fi-card-title" id="fi-reconcile">Đối soát số liệu</h2>
        <p className="fi-note">So sánh sổ doanh thu với các đơn đặt trong kỳ (tối đa 93 ngày) để chắc chắn không đơn nào bị sót hay ghi trùng.</p>
        {period.days > 93 ? <p className="fi-note">Kỳ đang chọn dài {period.days} ngày. Hãy chọn kỳ ngắn hơn để đối soát.</p>
          : !checking ? <Link className="fi-button is-ghost" href={`/dashboard/finance/reports?${periodQuery(period)}&check=1#fi-reconcile`}>Đối soát kỳ này</Link>
          : !check ? <p className="admin-error" role="alert">{financeErrorText[financeFailure(reconcile?.error ?? null)]}</p>
          : check.mismatches.length === 0 && Number(check.queued) === 0 ? (
            <p className="fi-ok" role="status">Khớp: đã kiểm tra {Number(check.checked).toLocaleString("vi-VN")} đơn đặt trong kỳ (kể cả đơn hủy, đơn chưa xong); sổ doanh thu ghi đúng, không thiếu, không trùng.</p>
          ) : (
            <div className="fi-warning" role="status">
              <span>{check.mismatches.length} đơn lệch giữa đơn hàng và sổ doanh thu{Number(check.queued) ? `, ${check.queued} đơn đang chờ ghi lại` : ""}: {check.mismatches.slice(0, 10).map((row) => row.order_code).join(", ")}{check.mismatches.length > 10 ? "…" : ""}</span>
              <form action={repairLedger}><PeriodFields period={period} /><ConfirmButton className="fi-button is-ghost" message="Ghi lại các đơn lệch theo trạng thái hiện tại của đơn?">Ghi lại các đơn lệch</ConfirmButton></form>
            </div>
          )}
      </section>
    </main>
  );
}
