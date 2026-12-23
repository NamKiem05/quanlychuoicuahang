import type { Metadata } from "next";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { readPeriod } from "@/lib/finance";
import { PeriodFilter } from "../../finance/finance-ui";
import { requireStockPage, stockErrorText, stockFailure, stockNotices } from "../stock-data";
import { Money, Pager, Qty, StockError, StockHeader, StockNotice, formatTime, stockMessages } from "../stock-ui";
import { SalesCard, salesMessage, type OverviewWarehouse, type SalesState } from "./sales-ui";

export const metadata: Metadata = { title: "Bán hàng trừ kho | GrowDesk" };

const pageSize = 50;
type Search = { view?: string; period?: string; from?: string; to?: string; status?: string; page?: string; message?: string; posted?: string; left?: string };
type Sale = {
  id: string; order_id: string; code: string; status: "posted" | "failed"; occurred_on: string; created_at: string;
  items: number; unrecipe_items: number; lines: number; negative: number; value: number | null;
};
type SalesList = { total: number; can_see_cost: boolean; failed: number; value: number | null; unrecipe: number; rows: Sale[] };
type Usage = {
  id: string; name: string; code: string; unit: string; received: number; sold: number; issued: number; counted: number;
  sold_value: number | null; issued_value: number | null; counted_value: number | null;
};
const description = "Nguyên liệu trừ theo từng đơn hoàn tất, và tổng nguyên liệu đã dùng so với kiểm kê để biết công thức có sát thực tế không.";

/* Stock taken by sales: the orders (default) or the ingredients used in the period (view=usage). */
export default async function StockSalesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireStockPage("/dashboard/stock/sales");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store, isOwner } = access;
  const query = await searchParams;
  const view = query.view === "usage" ? "usage" : "orders";
  const status = query.status === "failed" ? "failed" : "";
  const period = readPeriod({ period: query.period ?? "7d", from: query.from, to: query.to }, new Date());
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const notice = salesMessage(query) ?? stockMessages[query.message ?? ""];
  const periodQuery = `period=${period.preset}${period.preset === "custom" ? `&from=${period.from}&to=${period.to}` : ""}`;
  const href = (target: number) => `/dashboard/stock/sales?${periodQuery}${status ? "&status=failed" : ""}${target > 1 ? `&page=${target}` : ""}`;
  const header = <StockHeader title="Bán hàng trừ kho" active="/dashboard/stock/sales" description={description} />;

  const [overview, result] = await Promise.all([
    supabase.rpc("inventory_overview", { p_store: store.id }),
    view === "usage"
      ? supabase.rpc("inventory_usage_report", { p_store: store.id, p_from: period.from, p_to: period.to })
      : supabase.rpc("inventory_sales_list", { p_store: store.id, p_from: period.from, p_to: period.to, p_status: status || null,
        p_limit: pageSize, p_offset: (page - 1) * pageSize }),
  ]);
  const error = overview.error ?? result.error;
  if (error || !overview.data || !result.data) return <StockError header={header} text={stockErrorText[stockFailure(error)]} />;
  const { sales, warehouses } = overview.data as { sales: SalesState; warehouses?: OverviewWarehouse[] };

  const views = (
    <div className="fi-chips st-chips" role="group" aria-label="Xem theo">
      <Link className="fi-chip" href={`/dashboard/stock/sales?${periodQuery}`} aria-current={view === "orders" ? "true" : undefined}>Đơn đã trừ kho</Link>
      <Link className="fi-chip" href={`/dashboard/stock/sales?view=usage&${periodQuery}`} aria-current={view === "usage" ? "true" : undefined}>Nguyên liệu đã dùng</Link>
    </div>
  );

  return (
    <main className="admin-content fi-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <SalesCard sales={sales} isOwner={isOwner} back="sales" warehouses={warehouses ?? []} />
      {views}
      <PeriodFilter period={period} action="/dashboard/stock/sales" hidden={{ view: view === "usage" ? "usage" : "", status }} />
      {view === "orders" ? <OrdersView list={result.data as SalesList} status={status} periodQuery={periodQuery} page={page} href={href} />
        : <UsageView rows={(result.data as { can_see_cost: boolean; rows: Usage[] }).rows} canSeeCost={(result.data as { can_see_cost: boolean }).can_see_cost} />}
    </main>
  );
}

function OrdersView({ list, status, periodQuery, page, href }: { list: SalesList; status: string; periodQuery: string; page: number; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));
  return (
    <>
      {list.can_see_cost && (
        <section className="fi-kpis is-compact" aria-label="Trong kỳ">
          <article className="fi-kpi"><span>Đơn đã trừ kho</span><strong>{Number(list.total).toLocaleString("vi-VN")}</strong><small>Theo bộ lọc</small></article>
          <article className="fi-kpi"><span>Giá vốn nguyên liệu đã trừ</span><strong><Money value={Number(list.value ?? 0)} /></strong><small>Theo giá bình quân lúc trừ</small></article>
          <article className="fi-kpi"><span>Món chưa có công thức</span><strong>{Number(list.unrecipe).toLocaleString("vi-VN")}</strong><small>Đã bán nhưng không trừ kho</small></article>
        </section>
      )}
      <section className="fi-card" aria-label="Đơn đã trừ kho">
        <div className="fi-tools">
          <div className="fi-chips" role="group" aria-label="Lọc">
            <Link className="fi-chip" href={`/dashboard/stock/sales?${periodQuery}`} aria-current={!status ? "true" : undefined}>Tất cả</Link>
            <Link className="fi-chip" href={`/dashboard/stock/sales?${periodQuery}&status=failed`} aria-current={status ? "true" : undefined}>Chưa ghi được <span>{Number(list.failed)}</span></Link>
          </div>
        </div>
        {list.rows.length ? (
          <div className="fi-table-wrap"><table className="fi-table">
            <thead><tr><th>Đơn</th><th>Thời gian</th><th className="is-num">Món</th><th className="is-num">Nguyên liệu trừ</th><th>Ghi chú</th>
              {list.can_see_cost && <th className="is-num">Giá vốn</th>}</tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td><Link className="fi-link" href={`/dashboard/stock/sales/${row.id}`}>{row.code}</Link></td>
                <td className="is-nowrap">{formatTime(row.created_at)}</td>
                <td className="is-num">{row.items}</td>
                <td className="is-num">{row.status === "failed" ? "—" : row.lines}</td>
                <td>{row.status === "failed" ? <span className="st-status is-draft">Chưa ghi được</span> : <>
                  {Number(row.unrecipe_items) > 0 && <small>{row.unrecipe_items} món chưa có công thức</small>}
                  {Number(row.negative) > 0 && <small className="st-diff-minus">{row.negative} nguyên liệu bị âm kho</small>}
                  {!Number(row.unrecipe_items) && !Number(row.negative) && <small>—</small>}</>}</td>
                {list.can_see_cost && <td className="is-num">{row.status === "failed" ? "—" : <Money value={Number(row.value ?? 0)} />}</td>}
              </tr>
            ))}</tbody>
          </table></div>
        ) : <div className="fi-empty"><b>{status ? "Không có đơn nào chưa ghi được" : "Chưa có đơn nào trừ kho trong kỳ"}</b>
          <p>{status ? "Mọi đơn hoàn tất đã được ghi vào kho." : "Đơn chỉ trừ kho khi tự trừ kho đang bật và đơn chuyển sang hoàn tất."}</p></div>}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="đơn" href={href} />
      </section>
    </>
  );
}

function UsageView({ rows, canSeeCost }: { rows: Usage[]; canSeeCost: boolean }) {
  return (
    <section className="fi-card" aria-labelledby="st-usage">
      <h2 className="fi-card-title" id="st-usage">Nguyên liệu đã dùng trong kỳ</h2>
      <p className="fi-note">Bán hàng là lượng tính theo công thức. Kiểm kê âm nghĩa là thực tế dùng nhiều hơn công thức và phiếu xuất (hao hụt, định lượng thực tế lớn hơn); kiểm kê dương là dùng ít hơn.</p>
      {rows.length ? (
        <div className="fi-table-wrap"><table className="fi-table">
          <thead><tr><th>Nguyên liệu</th><th className="is-num">Nhập kho</th><th className="is-num">Bán hàng</th><th className="is-num">Xuất kho</th><th className="is-num">Chênh lệch kiểm kê</th>
            {canSeeCost && <><th className="is-num">Giá vốn bán hàng</th><th className="is-num">Giá trị chênh lệch</th></>}</tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id}>
              <td><Link className="fi-link" href={`/dashboard/stock/ingredients/${row.id}`}>{row.name}</Link><small>{row.code}</small></td>
              <td className="is-num">{Number(row.received) ? <Qty value={Number(row.received)} unit={row.unit} /> : "—"}</td>
              <td className="is-num">{Number(row.sold) ? <Qty value={Number(row.sold)} unit={row.unit} /> : "—"}</td>
              <td className="is-num">{Number(row.issued) ? <Qty value={Number(row.issued)} unit={row.unit} /> : "—"}</td>
              <td className="is-num">{Number(row.counted) ? <span className={Number(row.counted) < 0 ? "st-diff-minus" : "st-diff-plus"}><Qty value={Number(row.counted)} unit={row.unit} signed /></span> : "—"}</td>
              {canSeeCost && <>
                <td className="is-num">{Number(row.sold_value) ? <Money value={Number(row.sold_value)} /> : "—"}</td>
                <td className="is-num">{Number(row.counted_value) ? <Money value={Number(row.counted_value)} signed /> : "—"}</td>
              </>}
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="fi-empty"><b>Không có biến động nào trong kỳ</b><p>Hãy đổi khoảng thời gian.</p></div>}
    </section>
  );
}
