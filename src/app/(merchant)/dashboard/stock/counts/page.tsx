import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import Toast from "@/components/ui/toast";
import { documentStatuses, isDocumentStatus } from "@/lib/inventory";
import { loadWarehouses, requireStockPage, stockErrorText, stockFailure, stockNotices, warehouseChoices } from "../stock-data";
import { Money, Pager, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../stock-ui";
import StockDialog from "../stock-dialog";
import CountStartForm from "./count-start-form";

export const metadata: Metadata = { title: "Kiểm kê | GrowDesk" };

const pageSize = 30;
type Row = { id: string; code: string; status: string; counted_on: string; category: string | null; note: string; created_at: string; warehouse: string | null;
  lines: number; counted: number; differences: number; diff_value: number | null; created_by_name: string | null };

export default async function CountsPage({ searchParams }: { searchParams: Promise<{ page?: string; message?: string; add?: string }> }) {
  const access = await requireStockPage("/dashboard/stock/counts");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const notice = stockMessages[query.message ?? ""];
  const description = "Đếm hàng thực tế rồi xác nhận: tồn kho được đưa về số đếm, phần chênh lệch được ghi lại. Dùng kiểm kê lần đầu để ghi tồn đầu kỳ.";
  const [listResult, categoryResult, warehouses] = await Promise.all([
    supabase.rpc("inventory_counts_list", { p_store: store.id, p_limit: pageSize, p_offset: (page - 1) * pageSize }),
    supabase.rpc("inventory_ingredients_list", { p_store: store.id, p_search: null, p_category: null, p_filter: "active", p_limit: 1, p_offset: 0 }),
    loadWarehouses(supabase, store.id),
  ]);
  const showWarehouse = warehouses.rows.length > 1;
  if (listResult.error || !listResult.data) return <StockError header={<StockHeader title="Kiểm kê" active="/dashboard/stock/counts" description={description} />} text={stockErrorText[stockFailure(listResult.error)]} />;
  const list = listResult.data as { total: number; can_see_cost: boolean; rows: Row[] };
  const categories = (categoryResult.data as { categories?: string[] } | null)?.categories ?? [];
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));
  const header = (
    <StockHeader title="Kiểm kê" active="/dashboard/stock/counts" description={description} actions={
      <StockDialog trigger="+ Tạo phiếu kiểm kê" title="Phiếu kiểm kê mới" detailBase="/dashboard/stock/counts" openOnLoad={query.add === "1"}
        description="Chọn nguyên liệu cần đếm. Tồn kho trên hệ thống được ghi sẵn để so với số đếm.">
        <CountStartForm key={Number(list.total)} requestKey={randomUUID()} categories={categories} warehouses={warehouseChoices(warehouses.active)} />
      </StockDialog>} />
  );

  return (
    <main className="admin-content fi-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Danh sách phiếu kiểm kê">
        {list.rows.length ? (
          <div className="fi-table-wrap"><table className="fi-table">
            <thead><tr><th>Số phiếu</th><th>Ngày kiểm</th>{showWarehouse && <th>Kho</th>}<th>Phạm vi</th><th className="is-num">Đã đếm</th><th className="is-num">Chênh lệch</th>{list.can_see_cost && <th className="is-num">Giá trị chênh lệch</th>}<th>Trạng thái</th><th>Người lập</th></tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td><Link className="fi-link" href={`/dashboard/stock/counts/${row.id}`}>{row.code}</Link>{row.note && <small>{row.note}</small>}</td>
                <td className="is-nowrap">{formatDay(row.counted_on)}</td>
                {showWarehouse && <td>{row.warehouse ?? "—"}</td>}
                <td>{row.category ? `Nhóm ${row.category}` : "Tất cả"}</td>
                <td className="is-num">{row.counted}/{row.lines}</td>
                <td className="is-num">{row.status === "confirmed" ? row.differences : "—"}</td>
                {list.can_see_cost && <td className="is-num">{row.status === "confirmed" ? <Money value={Number(row.diff_value ?? 0)} signed /> : "—"}</td>}
                <td><span className={`st-status is-${row.status}`}>{isDocumentStatus(row.status) ? documentStatuses[row.status] : row.status}</span></td>
                <td><small>{row.created_by_name ?? "—"}<br />{formatTime(row.created_at)}</small></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="fi-empty"><b>Chưa có phiếu kiểm kê nào</b><p>Tạo phiếu kiểm kê đầu tiên để ghi số tồn thực tế của quán.</p>
            <Link className="fi-button" href="/dashboard/stock/counts?add=1">+ Tạo phiếu kiểm kê</Link></div>
        )}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="phiếu" href={(target) => `/dashboard/stock/counts${target > 1 ? `?page=${target}` : ""}`} />
      </section>
    </main>
  );
}
