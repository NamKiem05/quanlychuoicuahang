import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { vietnamDay } from "@/lib/finance";
import { documentStatuses, formatQuantity, isDocumentStatus } from "@/lib/inventory";
import ConfirmButton from "../../../finance/confirm-button";
import { loadIngredientOptions, loadSupplierOptions, loadWarehouses, requireStockPage, warehouseChoices, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { Money, StockError, StockHeader, StockNotice, formatDay, formatTime, stockMessages } from "../../stock-ui";
import { closeReceipt } from "../actions";
import StockDialog from "../../stock-dialog";
import ReceiptForm from "../receipt-form";

export const metadata: Metadata = { title: "Phiếu nhập | GrowDesk" };

type Receipt = {
  id: string; code: string; status: string; received_on: string; supplier_id: string | null; supplier: string | null;
  warehouse_id: string; warehouse: string | null; shipping_fee: number; note: string;
  total: number | null; created_at: string; confirmed_at: string | null; created_by_name: string | null; confirmed_by_name: string | null;
  lines: { id: string; ingredient_id: string; ingredient: string; code: string; unit: string; unit_label: string; base_unit: string; factor: number;
    quantity: number; base_quantity: number; unit_price: number; amount: number; shipping: number | null; expiry_date: string | null }[];
};

const messages: Record<string, { text: string; tone: "success" | "error" }> = {
  ...stockMessages,
  saved: { text: "Đã lưu phiếu nháp. Phiếu chưa tính vào kho cho đến khi xác nhận.", tone: "success" },
  "confirm-failed": { text: "Phiếu đã lưu nháp nhưng chưa xác nhận được. Hãy kiểm tra nguyên liệu (đang dùng) rồi xác nhận lại.", tone: "error" },
};

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!uuidPattern.test(id)) notFound();
  const access = await requireStockPage(`/dashboard/stock/receipts/${id}`);
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const back = { href: "/dashboard/stock/receipts", label: "Nhập kho" };
  const { data, error } = await supabase.rpc("inventory_receipt", { p_store: store.id, p_id: id });
  if (error?.code === "P0002") notFound();
  if (error || !data) return <StockError header={<StockHeader title="Phiếu nhập" active="/dashboard/stock/receipts" back={back} description="" />} text={stockErrorText[stockFailure(error)]} />;
  const receipt = data as Receipt;
  const notice = messages[query.message ?? ""];
  const statusLabel = isDocumentStatus(receipt.status) ? documentStatuses[receipt.status] : receipt.status;

  const draft = receipt.status === "draft";
  const warehouses = await loadWarehouses(supabase, store.id);
  let actions = <Link className="fi-button is-ghost" href="/dashboard/stock/receipts?add=1">+ Phiếu nhập mới</Link>;
  if (draft) {
    const [ingredients, suppliers] = await Promise.all([loadIngredientOptions(supabase, store.id), loadSupplierOptions(supabase, store.id)]);
    const initial = {
      id, requestKey: null, supplierId: receipt.supplier_id ?? "", warehouseId: receipt.warehouse_id, receivedOn: receipt.received_on, shippingFee: Number(receipt.shipping_fee) || null, note: receipt.note,
      lines: receipt.lines.map((line) => ({ ingredient_id: line.ingredient_id, unit: line.unit === "purchase" ? "purchase" as const : "base" as const, quantity: formatQuantity(line.quantity),
        unit_price: Number(line.unit_price).toLocaleString("vi-VN"), expiry_date: line.expiry_date ?? "" })),
    };
    actions = (
      <>
        <form action={closeReceipt}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="intent" value="cancel" />
          <ConfirmButton className="fi-button is-ghost" message={`Hủy phiếu nháp ${receipt.code}? Phiếu được giữ lại với trạng thái Đã hủy.`}>Hủy phiếu nháp</ConfirmButton>
        </form>
        <StockDialog wide trigger="Sửa phiếu nháp" triggerClassName="fi-button is-ghost" title={`Sửa phiếu nhập ${receipt.code}`} detailBase="/dashboard/stock/receipts"
          description="Phiếu nháp chưa tính vào kho. Lưu nháp để sửa tiếp, hoặc xác nhận để cộng vào kho.">
          {ingredients.error ? <p className="admin-error" role="alert">{stockErrorText[stockFailure(ingredients.error)]}</p>
            : <ReceiptForm key={JSON.stringify(initial)} options={ingredients.options} suppliers={suppliers} today={vietnamDay(new Date())} initial={initial}
              warehouses={warehouseChoices(warehouses.active)} />}
        </StockDialog>
        <form action={closeReceipt}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="intent" value="confirm" />
          <ConfirmButton className="fi-button" message={`Xác nhận nhập kho phiếu ${receipt.code}? Tồn kho và giá vốn được cập nhật ngay, phiếu đã xác nhận không sửa hay xóa được.`}>Xác nhận nhập kho</ConfirmButton>
        </form>
      </>
    );
  }

  const goods = receipt.lines.reduce((sum, line) => sum + Number(line.amount), 0);
  return (
    <main className="admin-content fi-page">
      <StockHeader title={`Phiếu nhập ${receipt.code}`} active="/dashboard/stock/receipts" back={back} actions={actions}
        description={draft ? `Nháp · lập bởi ${receipt.created_by_name ?? "—"} lúc ${formatTime(receipt.created_at)}. Chưa tính vào kho cho đến khi xác nhận.`
          : receipt.status === "confirmed" ? "Đã xác nhận: tồn kho đã cộng, phiếu không sửa được. Nhập sai thì lập phiếu xuất hoặc kiểm kê để điều chỉnh." : "Phiếu đã hủy, không tính vào kho."} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Thông tin phiếu">
        <dl className="st-facts">
          <div><dt>Trạng thái</dt><dd><span className={`st-status is-${receipt.status}`}>{statusLabel}</span></dd></div>
          <div><dt>Ngày nhập</dt><dd>{formatDay(receipt.received_on)}</dd></div>
          {warehouses.rows.length > 1 && <div><dt>Nhập vào kho</dt><dd>{receipt.warehouse ?? "—"}</dd></div>}
          <div><dt>Nhà cung cấp</dt><dd>{receipt.supplier_id ? <Link className="fi-link" href={`/dashboard/stock/suppliers/${receipt.supplier_id}`}>{receipt.supplier}</Link> : "—"}</dd></div>
          <div><dt>Người lập</dt><dd>{receipt.created_by_name ?? "—"}<br /><small>{formatTime(receipt.created_at)}</small></dd></div>
          {receipt.confirmed_at && <div><dt>Người xác nhận</dt><dd>{receipt.confirmed_by_name ?? "—"}<br /><small>{formatTime(receipt.confirmed_at)}</small></dd></div>}
        </dl>
        {receipt.note && <p className="fi-note st-gap-top">{receipt.note}</p>}
      </section>
      <section className="fi-card" aria-label="Nguyên liệu nhập">
        <div className="fi-table-wrap"><table className="fi-table">
          <thead><tr><th>Nguyên liệu</th><th className="is-num">Số lượng</th><th className="is-num">Quy ra tồn kho</th><th className="is-num">Đơn giá</th><th className="is-num">Thành tiền</th><th className="is-num">Phí vận chuyển</th><th>Hạn sử dụng</th></tr></thead>
          <tbody>{receipt.lines.map((line) => (
            <tr key={line.id}>
              <td><Link className="fi-link" href={`/dashboard/stock/ingredients/${line.ingredient_id}`}>{line.ingredient}</Link><small>{line.code}</small></td>
              <td className="is-num">{formatQuantity(line.quantity)} {line.unit_label}</td>
              <td className="is-num">{formatQuantity(line.base_quantity)} {line.base_unit}</td>
              <td className="is-num"><Money value={Number(line.unit_price)} /></td>
              <td className="is-num"><Money value={Number(line.amount)} /></td>
              <td className="is-num">{line.shipping === null ? "—" : <Money value={Number(line.shipping)} />}</td>
              <td>{line.expiry_date ? formatDay(line.expiry_date) : <small>—</small>}</td>
            </tr>
          ))}</tbody>
          <tfoot>
            <tr><th colSpan={4}>Tiền hàng</th><td className="is-num"><Money value={goods} /></td><td colSpan={2} /></tr>
            <tr><th colSpan={4}>Phí vận chuyển</th><td className="is-num"><Money value={Number(receipt.shipping_fee)} /></td><td colSpan={2} /></tr>
            <tr><th colSpan={4}>Tổng cộng</th><td className="is-num"><b><Money value={Number(receipt.total ?? goods + Number(receipt.shipping_fee))} /></b></td><td colSpan={2} /></tr>
          </tfoot>
        </table></div>
      </section>
    </main>
  );
}
