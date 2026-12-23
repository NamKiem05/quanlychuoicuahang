import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import Toast from "@/components/ui/toast";
import { vietnamDay } from "@/lib/finance";
import { documentStatuses, isDocumentStatus } from "@/lib/inventory";
import { loadIngredientOptions, loadSupplierOptions, loadWarehouses, requireStockPage, warehouseChoices, stockErrorText, stockFailure, stockNotices } from "../stock-data";
import { Money, Pager, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../stock-ui";
import StockDialog from "../stock-dialog";
import ReceiptForm from "./receipt-form";

export const metadata: Metadata = { title: "Nhập kho | GrowDesk" };

const pageSize = 30;
type Search = { status?: string; page?: string; message?: string; add?: string };
type Row = { id: string; code: string; status: string; received_on: string; supplier: string | null; warehouse: string | null; lines: number; amount: number; created_at: string; created_by_name: string | null };

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const access = await requireStockPage("/dashboard/stock/receipts");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const status = isDocumentStatus(query.status) ? query.status : "";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const notice = stockMessages[query.message ?? ""];
  const href = (changes: { status?: string; page?: number }) => {
    const params = new URLSearchParams();
    const nextStatus = changes.status ?? status;
    const nextPage = changes.page ?? page;
    if (nextStatus) params.set("status", nextStatus);
    if (nextPage > 1) params.set("page", String(nextPage));
    return `/dashboard/stock/receipts${params.size ? `?${params.toString()}` : ""}`;
  };

  const description = "Phiếu nhập hàng từ nhà cung cấp. Phiếu nháp chưa tính vào kho; khi xác nhận, tồn kho và giá vốn bình quân được cập nhật và phiếu không sửa được nữa.";
  const [{ data, error }, ingredients, suppliers, warehouses] = await Promise.all([
    supabase.rpc("inventory_receipts_list", {
      p_store: store.id, p_status: status || null, p_from: null, p_to: null, p_limit: pageSize, p_offset: (page - 1) * pageSize,
    }),
    loadIngredientOptions(supabase, store.id),
    loadSupplierOptions(supabase, store.id),
    loadWarehouses(supabase, store.id),
  ]);
  // The warehouse column only once the store has more than one warehouse.
  const showWarehouse = warehouses.rows.length > 1;
  if (error || !data) return <StockError header={<StockHeader title="Nhập kho" active="/dashboard/stock/receipts" description={description} />} text={stockErrorText[stockFailure(error)]} />;
  const list = data as { total: number; rows: Row[] };
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));

  const today = vietnamDay(new Date());
  const addReceipt = (
    <StockDialog wide trigger="+ Tạo phiếu nhập" title="Tạo phiếu nhập" detailBase="/dashboard/stock/receipts" openOnLoad={query.add === "1"}
      description="Ghi số lượng và đơn giá theo hóa đơn. Lưu nháp để sửa sau, hoặc xác nhận ngay để cộng vào kho.">
      {ingredients.error ? <p className="admin-error" role="alert">{stockErrorText[stockFailure(ingredients.error)]}</p>
        : ingredients.options.length ? <ReceiptForm options={ingredients.options} suppliers={suppliers} today={today} warehouses={warehouseChoices(warehouses.active)}
          initial={{ id: null, requestKey: randomUUID(), supplierId: "", warehouseId: "", receivedOn: today, shippingFee: null, note: "", lines: [] }} />
        : <div className="fi-empty"><b>Chưa có nguyên liệu nào</b><p>Thêm nguyên liệu trước rồi mới nhập kho được.</p>
          <Link className="fi-button" href="/dashboard/stock/ingredients?add=1">+ Thêm nguyên liệu</Link></div>}
    </StockDialog>
  );
  const header = <StockHeader title="Nhập kho" active="/dashboard/stock/receipts" actions={addReceipt} description={description} />;

  return (
    <main className="admin-content fi-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Danh sách phiếu nhập">
        <div className="fi-chips st-chips" role="group" aria-label="Lọc theo trạng thái">
          <Link className="fi-chip" href={href({ status: "", page: 1 })} aria-current={!status ? "true" : undefined}>Tất cả</Link>
          {(Object.keys(documentStatuses) as (keyof typeof documentStatuses)[]).map((key) => (
            <Link key={key} className="fi-chip" href={href({ status: key, page: 1 })} aria-current={status === key ? "true" : undefined}>{documentStatuses[key]}</Link>
          ))}
        </div>
        {list.rows.length ? (
          <div className="fi-table-wrap"><table className="fi-table">
            <thead><tr><th>Số phiếu</th><th>Ngày nhập</th><th>Nhà cung cấp</th>{showWarehouse && <th>Kho</th>}<th className="is-num">Số dòng</th><th className="is-num">Tổng tiền</th><th>Trạng thái</th><th>Người lập</th></tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td><Link className="fi-link" href={`/dashboard/stock/receipts/${row.id}`}>{row.code}</Link></td>
                <td className="is-nowrap">{formatDay(row.received_on)}</td>
                <td>{row.supplier ?? <small>—</small>}</td>
                {showWarehouse && <td>{row.warehouse ?? "—"}</td>}
                <td className="is-num">{row.lines}</td>
                <td className="is-num"><Money value={Number(row.amount)} /></td>
                <td><span className={`st-status is-${row.status}`}>{isDocumentStatus(row.status) ? documentStatuses[row.status] : row.status}</span></td>
                <td><small>{row.created_by_name ?? "—"}<br />{formatTime(row.created_at)}</small></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="fi-empty">
            <b>{status ? "Không có phiếu nào ở trạng thái này" : "Chưa có phiếu nhập nào"}</b>
            <p>Mỗi lần mua nguyên liệu, hãy lập một phiếu nhập: tồn kho và giá vốn sẽ tự cập nhật.</p>
            {!status && <Link className="fi-button" href="/dashboard/stock/receipts?add=1">+ Tạo phiếu nhập</Link>}
          </div>
        )}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="phiếu" href={(target) => href({ page: target })} />
      </section>
    </main>
  );
}
