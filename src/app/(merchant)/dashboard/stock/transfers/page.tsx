import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import Toast from "@/components/ui/toast";
import { vietnamDay } from "@/lib/finance";
import { loadIngredientOptions, loadWarehouses, requireStockPage, stockErrorText, stockFailure, stockNotices, warehouseChoices } from "../stock-data";
import StockDialog from "../stock-dialog";
import { Money, Pager, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../stock-ui";
import TransferForm from "./transfer-form";

export const metadata: Metadata = { title: "Điều chuyển kho | GrowDesk" };

const pageSize = 30;
type Row = {
  id: string; code: string; transferred_on: string; from: string | null; to: string | null; note: string; created_at: string;
  value: number | null; lines: number; created_by_name: string | null;
};

export default async function TransfersPage({ searchParams }: { searchParams: Promise<{ page?: string; message?: string; add?: string }> }) {
  const access = await requireStockPage("/dashboard/stock/transfers");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store, isOwner } = access;
  const query = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const notice = stockMessages[query.message ?? ""];
  const description = "Chuyển nguyên liệu giữa các kho của quán, ví dụ từ kho chính ra quầy bếp. Hàng mang theo giá vốn bình quân của kho chuyển đi; tổng tồn của quán không đổi.";

  const [{ data, error }, ingredients, warehouses] = await Promise.all([
    supabase.rpc("inventory_transfers_list", { p_store: store.id, p_from: null, p_to: null, p_limit: pageSize, p_offset: (page - 1) * pageSize }),
    loadIngredientOptions(supabase, store.id),
    loadWarehouses(supabase, store.id),
  ]);
  if (error || !data) return <StockError header={<StockHeader title="Điều chuyển kho" active="/dashboard/stock/transfers" description={description} />} text={stockErrorText[stockFailure(error)]} />;
  const list = data as { total: number; can_see_cost: boolean; rows: Row[] };
  const pages = Math.max(1, Math.ceil(Number(list.total) / pageSize));

  // Only ingredients in stock somewhere can move; the form shows what the source warehouse holds.
  const options = ingredients.options.filter((option) => Object.values(option.stock ?? {}).some((qty) => Number(qty) > 0));
  const choices = warehouseChoices(warehouses.active);
  const needWarehouse = (
    <div className="ui-empty"><b>Cần ít nhất hai kho đang dùng</b>
      <p>{isOwner ? "Thêm một kho nữa (ví dụ Quầy bếp) rồi mới điều chuyển được." : "Chủ quán thêm kho thứ hai rồi mới điều chuyển được."}</p>
      {isOwner && <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/warehouses?add=1"><SidebarIcon name="plus" />Thêm kho</Link>}</div>
  );
  const addTransfer = (
    <StockDialog wide trigger={<><SidebarIcon name="plus" />Tạo phiếu điều chuyển</>} title="Tạo phiếu điều chuyển" detailBase="/dashboard/stock/transfers" openOnLoad={query.add === "1"}
      description="Chọn kho chuyển đi, kho nhận và nguyên liệu. Kho chuyển đi không đủ hàng thì cả phiếu không được ghi.">
      {ingredients.error || warehouses.error ? <p className="ui-alert ui-alert-danger" role="alert">{stockErrorText[stockFailure(ingredients.error ?? warehouses.error)]}</p>
        : choices.length < 2 ? needWarehouse
        : options.length ? <TransferForm requestKey={randomUUID()} options={options} today={vietnamDay(new Date())} warehouses={choices} />
        : <div className="ui-empty"><b>Chưa có nguyên liệu nào còn tồn</b><p>Nhập kho trước rồi mới điều chuyển được.</p>
          <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/receipts?add=1"><SidebarIcon name="plus" />Tạo phiếu nhập</Link></div>}
    </StockDialog>
  );
  const header = <StockHeader title="Điều chuyển kho" active="/dashboard/stock/transfers" actions={addTransfer} description={description} />;

  return (
    <main className="admin-content sk-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="ui-card" aria-label="Danh sách phiếu điều chuyển">
        {list.rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table">
            <thead><tr><th>Số phiếu</th><th>Ngày</th><th>Từ kho</th><th>Đến kho</th><th className="ui-num">Số dòng</th>{list.can_see_cost && <th className="ui-num">Giá trị</th>}<th>Người lập</th></tr></thead>
            <tbody>{list.rows.map((row) => (
              <tr key={row.id}>
                <td><Link className="ui-link" href={`/dashboard/stock/transfers/${row.id}`}>{row.code}</Link>{row.note && <small>{row.note}</small>}</td>
                <td className="sk-nowrap">{formatDay(row.transferred_on)}</td>
                <td>{row.from ?? "—"}</td>
                <td>{row.to ?? "—"}</td>
                <td className="ui-num">{row.lines}</td>
                {list.can_see_cost && <td className="ui-num"><Money value={Number(row.value ?? 0)} /></td>}
                <td><small>{row.created_by_name ?? "—"}<br />{formatTime(row.created_at)}</small></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : choices.length < 2 ? needWarehouse : (
          <div className="ui-empty">
            <b>Chưa có phiếu điều chuyển nào</b>
            <p>Lập phiếu điều chuyển mỗi khi mang nguyên liệu từ kho này sang kho khác, để tồn từng kho luôn đúng.</p>
            <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/transfers?add=1"><SidebarIcon name="plus" />Tạo phiếu điều chuyển</Link>
          </div>
        )}
        <Pager page={page} pages={pages} total={Number(list.total)} unit="phiếu" href={(target) => `/dashboard/stock/transfers${target > 1 ? `?page=${target}` : ""}`} />
      </section>
    </main>
  );
}
