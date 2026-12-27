import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dashboardMessages, formatPrice, getPlanFeatures, orderStatusLabels, requireDashboardPage } from "../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import OrderPagination from "@/components/retail/order-pagination";
import { readRefundFilters, refundAccountText, refundPageSize, type RefundFilters } from "@/lib/refunds";
import { loadRefunds } from "./refunds-data";
import { refundReceiptUrls } from "@/lib/refund-receipt";
import RefundRecordDialog from "./refund-record-dialog";
import "./refunds.css";

export const metadata: Metadata = { title: "Hoàn tiền | Quản lý cửa hàng" };
// Refunds are per-request (getMerchantContext awaits connection()), so this page is allowed to block.
export const instant = false;

const time = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });

/** How long a refund has been waiting, in words ("2 giờ", "3 ngày"). */
function waited(iso: string, now: number) {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} phút`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} giờ`;
  return `${Math.round(minutes / 1440)} ngày`;
}

/*
 * Refunds (202612260006), owner and managers. "Cần hoàn tiền": orders cancelled or rejected after the
 * customer paid by transfer, still to refund; only the owner records the refund. "Đã hoàn tiền": refunds
 * recorded, of cancelled orders and (Plus, Tài chính) after completion, with dates, totals and CSV.
 */
export default async function RefundsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/refunds"), searchParams]);
  if (!store) redirect("/dashboard");
  const filters = readRefundFilters(query);
  const done = filters.tab === "done";
  const dueFilters: RefundFilters = { ...filters, tab: "due", page: 1 };
  const [result, dueSummary, features] = await Promise.all([
    done && filters.error ? null : loadRefunds(filters),
    done ? loadRefunds(dueFilters, 1, 0) : null,
    getPlanFeatures(store.id),
  ]);
  const message = typeof query.message === "string" ? dashboardMessages[query.message] : undefined;
  const ok = result?.status === "ok" ? result : null;
  // Receipt photos of the refunds shown (owner and managers read the bucket, 202612270002).
  const receiptUrls = done && ok ? await refundReceiptUrls(supabase, ok.rows.map((row) => row.receipt_path)) : new Map<string, string>();
  const dueCount = done ? (dueSummary?.status === "ok" ? dueSummary.total : null) : ok?.total ?? null;
  const now = new Date().getTime();
  const dateQuery = { tab: "done", from: filters.from, to: filters.to };
  const exportHref = `/dashboard/refunds/export?${new URLSearchParams({ from: filters.from, to: filters.to })}`;

  return (
    <main className="admin-content rf-page">
      <header className="rf-header">
        <div>
          <span className="dashboard-kicker">QUẢN LÝ BÁN HÀNG / HOÀN TIỀN</span>
          <h1 className="admin-page-title">Hoàn tiền</h1>
          <p className="rf-lead">Đơn khách đã chuyển khoản nhưng bị hủy hoặc từ chối cần trả lại tiền. GrowDesk không tự chuyển tiền: bạn chuyển trả trong ứng dụng ngân hàng rồi ghi nhận ở đây.</p>
        </div>
      </header>
      <Toast message={message} variant={typeof query.message === "string" ? toastVariantForMessage(query.message) : "success"} />

      <nav className="rf-tabs" aria-label="Nhóm hoàn tiền">
        <Link href="/dashboard/refunds" aria-current={!done ? "page" : undefined}>Cần hoàn tiền{dueCount !== null && <span className="rf-tab-count" data-has={dueCount > 0 || undefined}>{dueCount}</span>}</Link>
        <Link href={`/dashboard/refunds?${new URLSearchParams(dateQuery)}`} aria-current={done ? "page" : undefined}>Đã hoàn tiền</Link>
      </nav>

      {done && <form className="rf-filters" action="/dashboard/refunds">
        <input type="hidden" name="tab" value="done" />
        <label className="ui-field"><span>Từ ngày</span><input className="ui-input" type="date" name="from" defaultValue={filters.from} required /></label>
        <label className="ui-field"><span>Đến ngày</span><input className="ui-input" type="date" name="to" defaultValue={filters.to} required /></label>
        <button type="submit" className="ui-btn">Xem</button>
        {ok && ok.total > 0 && <a className="ui-btn ui-btn-ghost rf-export" href={exportHref}>Xuất CSV</a>}
      </form>}
      {done && filters.error && <p className="ui-alert ui-alert-warning" role="alert">{filters.error}</p>}

      {result && result.status !== "ok" && <p className="ui-alert ui-alert-danger" role="alert">{
        result.status === "migration" ? "Chưa có dữ liệu hoàn tiền. Hãy chạy migration 202612260006_refund_center." :
        result.status === "forbidden" ? "Chỉ chủ cửa hàng và quản lý xem được trang này." : "Chưa tải được danh sách hoàn tiền. Hãy tải lại trang."
      }</p>}

      {ok && <section className="rf-summary" aria-label="Tổng kết">
        <div><span>{done ? "Khoản đã hoàn" : "Đơn cần hoàn"}</span><b>{ok.total.toLocaleString("vi-VN")}</b></div>
        <div><span>{done ? "Tổng đã hoàn" : "Tổng cần hoàn"}</span><b data-tone={!done && ok.total > 0 ? "due" : undefined}>{formatPrice(ok.totalAmount)}</b></div>
        {!done && !ok.owner && ok.total > 0 && <p className="rf-summary-note">Chỉ chủ cửa hàng ghi nhận được đã hoàn tiền. Bạn có thể nhắc chủ cửa hàng xử lý các đơn dưới đây.</p>}
      </section>}

      {ok && (ok.rows.length ? <div className="ui-table-wrap rf-table-wrap"><table className="ui-table rf-table">
        <thead><tr>
          <th>Đơn</th><th>Khách</th>
          {done ? <><th>Ghi nhận lúc</th><th>Loại</th></> : <><th>Hủy lúc</th><th>Đã chờ</th></>}
          <th className="ui-num">{done ? "Đã hoàn" : "Cần hoàn"}</th>
          {done ? <><th>Mã giao dịch</th><th>Ghi chú / lý do</th><th>Người ghi</th><th>Biên lai</th></> : <th><span className="sr-only">Thao tác</span></th>}
        </tr></thead>
        <tbody>{ok.rows.map((row) => <tr key={`${row.kind}-${row.row_id}`}>
          <td data-label="Đơn"><b className="rf-code">{row.public_code}</b><small>{orderStatusLabels[row.order_status] ?? row.order_status}</small></td>
          <td data-label="Khách"><span className="rf-customer">{row.customer_name || "Khách"}</span>{row.customer_phone && <a href={`tel:${row.customer_phone}`}>{row.customer_phone}</a>}
            {row.kind === "cancelled" && (refundAccountText(row)
              ? <small className="rf-account">{refundAccountText(row)}</small>
              : !done && <small className="rf-account is-missing">Chưa gửi tài khoản nhận tiền</small>)}</td>
          <td data-label={done ? "Ghi nhận lúc" : "Hủy lúc"} className="rf-nowrap">{time(row.happened_at)}</td>
          {done
            ? <td data-label="Loại"><span className={`ui-badge ${row.kind === "cancelled" ? "ui-badge-info" : "ui-badge-warning"}`}>{row.kind === "cancelled" ? "Đơn hủy" : "Sau khi hoàn tất"}</span></td>
            : <td data-label="Đã chờ" className="rf-nowrap">{waited(row.happened_at, now)}</td>}
          <td data-label={done ? "Đã hoàn" : "Cần hoàn"} className="ui-num"><b>{formatPrice(Number(row.amount_vnd))}</b>{row.kind === "partial" && <small>/ {formatPrice(Number(row.total_vnd))}</small>}</td>
          {done ? <>
            <td data-label="Mã giao dịch">{row.reference || <span className="rf-muted">—</span>}</td>
            <td data-label="Ghi chú / lý do" className="rf-note">{row.note || <span className="rf-muted">—</span>}</td>
            <td data-label="Người ghi">{row.recorded_by_name || <span className="rf-muted">—</span>}</td>
            <td data-label="Biên lai">{row.receipt_path && receiptUrls.get(row.receipt_path)
              ? <a className="rf-receipt-link" href={receiptUrls.get(row.receipt_path)} target="_blank" rel="noopener noreferrer">Xem ảnh</a>
              : <span className="rf-muted">{row.receipt_path ? "Chưa tải được" : "Không có (ghi trước 27/12)"}</span>}</td>
          </> : <td className="rf-actions">{ok.owner
            ? <RefundRecordDialog storeId={store.id} orderId={row.order_id} orderCode={row.public_code} amount={formatPrice(Number(row.amount_vnd))} amountVnd={Number(row.amount_vnd)}
              customer={row.customer_name || "Khách"} phone={row.customer_phone}
              account={row.account_holder && row.account_bank_code && row.account_last4
                ? { holder: row.account_holder, bankCode: row.account_bank_code, number: row.account_number ?? null, last4: row.account_last4 } : null} />
            : <span className="ui-badge ui-badge-warning">Chờ chủ cửa hàng</span>}</td>}
        </tr>)}</tbody>
      </table></div> : <div className="rf-empty">
        <b>{done ? "Không có khoản hoàn tiền nào trong khoảng ngày này." : "Không có đơn nào cần hoàn tiền."}</b>
        <p>{done ? "Thử chọn khoảng ngày khác." : "Khi một đơn đã chuyển khoản bị hủy hoặc từ chối, đơn đó hiện ở đây để bạn trả lại tiền cho khách."}</p>
      </div>)}

      {ok && <OrderPagination basePath="/dashboard/refunds" currentPage={filters.page} pageSize={refundPageSize} totalItems={ok.total} query={done ? dateQuery : {}} />}

      {ok?.owner && <p className="rf-footnote">{features.includes("finance")
        ? <>Hoàn tiền một phần cho đơn đã hoàn tất (ví dụ giao thiếu món) ghi ở <Link href="/dashboard/finance/reports#fi-refunds">Tài chính · Báo cáo</Link>, và cũng hiện trong tab Đã hoàn tiền.</>
        : "Hoàn tiền một phần cho đơn đã hoàn tất có trong gói Plus (Tài chính)."}</p>}
    </main>
  );
}
