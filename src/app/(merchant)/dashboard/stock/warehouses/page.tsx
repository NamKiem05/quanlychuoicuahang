import type { Metadata } from "next";
import SidebarIcon from "@/components/ui/sidebar-icon";
import Link from "next/link";
import Toast from "@/components/ui/toast";
import { formatQuantity } from "@/lib/inventory";
import ConfirmButton from "@/components/ui/confirm-submit";
import { setSalesDeduct } from "../sales/actions";
import { salesMessage } from "../sales/sales-ui";
import { loadWarehouses, requireStockPage, stockErrorText, stockFailure, stockNotices } from "../stock-data";
import StockDialog from "../stock-dialog";
import { Money, StockError, StockHeader, StockNotice, formatTime, stockMessages } from "../stock-ui";
import { setWarehouseActive } from "./actions";
import WarehouseForm from "./warehouse-form";

export const metadata: Metadata = { title: "Danh sách kho | GrowDesk" };

const messages: Record<string, { text: string; tone: "success" | "error" }> = {
  ...stockMessages,
  deactivated: { text: "Đã ngừng dùng kho. Phiếu cũ của kho vẫn được giữ.", tone: "success" },
  "has-stock": { text: "Kho còn hàng (hoặc đang âm). Hãy điều chuyển hết sang kho khác hoặc kiểm kê về 0 trước khi ngừng dùng.", tone: "error" },
  "has-drafts": { text: "Kho còn phiếu nhập hoặc phiếu kiểm kê nháp. Hãy xác nhận hoặc hủy các phiếu đó trước.", tone: "error" },
  default: { text: "Kho mặc định luôn được dùng, không ngừng dùng được.", tone: "error" },
  sales: { text: "Kho này đang bị trừ khi bán. Hãy chọn kho khác để trừ khi bán trước.", tone: "error" },
  limit: { text: "Quán đã có đủ 5 kho đang dùng. Hãy ngừng dùng một kho trước.", tone: "error" },
};

export default async function WarehousesPage({ searchParams }: { searchParams: Promise<{ message?: string; add?: string }> }) {
  const access = await requireStockPage("/dashboard/stock/warehouses");
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const query = await searchParams;
  const notice = salesMessage(query) ?? messages[query.message ?? ""];
  const description = "Các nơi quán cất nguyên liệu, ví dụ kho chính và quầy bếp. Phiếu nhập, xuất, kiểm kê ghi theo từng kho; điều chuyển để mang hàng giữa các kho.";
  const { error, rows, active, canManage, limit } = await loadWarehouses(supabase, store.id);
  if (error) return <StockError header={<StockHeader title="Danh sách kho" active="/dashboard/stock/warehouses" description={description} />} text={stockErrorText[stockFailure(error)]} />;
  const salesOn = rows.some((row) => row.sales);
  const full = active.length >= limit;

  const addWarehouse = canManage && (full
    ? <span className="ui-hint">Đã đủ {limit} kho đang dùng</span>
    : <StockDialog trigger={<><SidebarIcon name="plus" />Thêm kho</>} title="Thêm kho" detailBase="/dashboard/stock/warehouses" openOnLoad={query.add === "1"}
      description={`Mỗi quán có tối đa ${limit} kho đang dùng. Kho mới bắt đầu trống: nhập kho hoặc điều chuyển hàng vào.`}>
      <WarehouseForm key={rows.length} />
    </StockDialog>);
  const header = <StockHeader title="Danh sách kho" active="/dashboard/stock/warehouses" actions={addWarehouse || undefined} description={description} />;

  return (
    <main className="admin-content sk-page">
      {header}
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="ui-card" aria-label="Các kho của quán">
        {rows.length ? (
          <div className="ui-table-wrap"><table className="ui-table sk-warehouse-table">
            <thead><tr><th>Kho</th><th className="ui-num">Nguyên liệu còn hàng</th><th className="ui-num">Âm kho</th>{canManage && <th className="ui-num">Giá trị tồn</th>}
              <th className="ui-num">Phiếu nháp</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <td><b>{row.name}</b>
                  {row.is_default && <small>Kho mặc định: phiếu không chọn kho ghi vào đây</small>}
                  {row.sales && <small>Đơn hoàn tất trừ nguyên liệu ở kho này (từ {formatTime(row.sales_since)})</small>}</td>
                <td className="ui-num">{formatQuantity(row.in_stock)}</td>
                <td className="ui-num">{Number(row.negative) > 0 ? <span className="sk-diff-minus">{formatQuantity(row.negative)}</span> : "0"}</td>
                {canManage && <td className="ui-num"><Money value={Number(row.value ?? 0)} /></td>}
                <td className="ui-num">{formatQuantity(row.drafts)}</td>
                <td><span className={`ui-badge${row.active ? " ui-badge-success" : ""}`}>{row.active ? "Đang dùng" : "Ngừng dùng"}</span></td>
                <td>
                  <div className="sk-row-actions">
                    {row.active && <Link className="ui-link" href={`/dashboard/stock/ingredients?warehouse=${row.id}`}>Xem tồn</Link>}
                    {canManage && (
                      <StockDialog trigger="Đổi tên" triggerClassName="ui-link" title={`Đổi tên kho ${row.name}`} detailBase="/dashboard/stock/warehouses">
                        <WarehouseForm key={row.name} id={row.id} name={row.name} />
                      </StockDialog>
                    )}
                    {canManage && row.active && salesOn && !row.sales && (
                      <form action={setSalesDeduct}>
                        <input type="hidden" name="on" value="true" />
                        <input type="hidden" name="move" value="true" />
                        <input type="hidden" name="back" value="warehouses" />
                        <input type="hidden" name="warehouse_id" value={row.id} />
                        <ConfirmButton className="ui-link" message={`Trừ khi bán ở kho ${row.name}? Đơn hoàn tất từ bây giờ trừ nguyên liệu ở kho này; những gì đã trừ vẫn giữ ở kho cũ.`}>
                          Trừ khi bán ở đây</ConfirmButton>
                      </form>
                    )}
                    {canManage && !row.is_default && !row.sales && (row.active || !full) && (
                      <form action={setWarehouseActive}>
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="active" value={row.active ? "false" : "true"} />
                        <ConfirmButton className="ui-link" message={row.active
                          ? `Ngừng dùng kho ${row.name}? Kho phải trống và không còn phiếu nháp. Phiếu cũ của kho vẫn được giữ.`
                          : `Dùng lại kho ${row.name}?`}>{row.active ? "Ngừng dùng" : "Dùng lại"}</ConfirmButton>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="ui-empty"><b>Quán chưa có kho nào</b>
            <p>Kho mặc định được tạo khi bạn thêm nguyên liệu đầu tiên.</p>
            <Link className="ui-btn ui-btn-primary" href="/dashboard/stock/ingredients?add=1"><SidebarIcon name="plus" />Thêm nguyên liệu</Link></div>
        )}
        <p className="sk-note sk-gap-top">{canManage
          ? <>Chỉ chủ quán thêm, đổi tên hay ngừng dùng kho. Kho chỉ ngừng dùng được khi đã trống và không còn phiếu nháp. Tồn theo kho xem ở <Link className="ui-link" href="/dashboard/stock">Tổng quan kho</Link>.</>
          : "Chỉ chủ quán thêm, đổi tên hay ngừng dùng kho."}</p>
      </section>
    </main>
  );
}
