import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Toast from "@/components/ui/toast";
import { documentStatuses, isDocumentStatus } from "@/lib/inventory";
import ConfirmButton from "../../../finance/confirm-button";
import { requireStockPage, stockErrorText, stockFailure, stockNotices, uuidPattern } from "../../stock-data";
import { Money, StockError, StockHeader, StockNotice, formatDay, stockMessages } from "../../stock-ui";
import { setSupplierActive } from "../actions";
import StockDialog from "../../stock-dialog";
import SupplierForm from "../supplier-form";

export const metadata: Metadata = { title: "Nhà cung cấp | GrowDesk" };

type Supplier = {
  id: string; name: string; phone: string; address: string; contact_name: string; note: string; active: boolean; can_see_cost: boolean;
  receipts: { id: string; code: string; received_on: string; status: string; total: number | null }[];
  ingredients: { id: string; name: string; base_unit: string; receipts: number; last_received_on: string; last_price: number | null; last_unit: string }[];
};

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ message?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!uuidPattern.test(id)) notFound();
  const access = await requireStockPage(`/dashboard/stock/suppliers/${id}`);
  if (access.status !== "ok") return <StockNotice {...stockNotices[access.status]} />;
  const { context: { supabase }, store } = access;
  const back = { href: "/dashboard/stock/suppliers", label: "Nhà cung cấp" };
  const { data, error } = await supabase.rpc("inventory_supplier", { p_store: store.id, p_id: id });
  if (error?.code === "P0002") notFound();
  if (error || !data) return <StockError header={<StockHeader title="Nhà cung cấp" active="/dashboard/stock/suppliers" back={back} description="" />} text={stockErrorText[stockFailure(error)]} />;
  const supplier = data as Supplier;
  const notice = stockMessages[query.message ?? ""];

  const actions = <>
    <StockDialog trigger="Sửa" title="Sửa nhà cung cấp" detailBase="/dashboard/stock/suppliers" description="Thay đổi được ghi vào Lịch sử thay đổi của quán.">
      <SupplierForm key={JSON.stringify([supplier.name, supplier.phone, supplier.address, supplier.contact_name, supplier.note])} initial={{ id, name: supplier.name, phone: supplier.phone, address: supplier.address, contactName: supplier.contact_name, note: supplier.note }} />
    </StockDialog>
    <form action={setSupplierActive}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={supplier.active ? "0" : "1"} />
      {supplier.active
        ? <ConfirmButton className="fi-button is-ghost" message={`Ngừng hợp tác với "${supplier.name}"? Nhà cung cấp không hiện khi lập phiếu nhập mới, lịch sử vẫn được giữ.`}>Ngừng hợp tác</ConfirmButton>
        : <button type="submit" className="fi-button is-ghost">Hợp tác lại</button>}
    </form>
  </>;
  const confirmed = supplier.receipts.filter((receipt) => receipt.status === "confirmed");
  const spent = confirmed.reduce((sum, receipt) => sum + Number(receipt.total ?? 0), 0);
  const lastOn = confirmed.reduce<string | null>((last, receipt) => (!last || receipt.received_on > last ? receipt.received_on : last), null);
  const tel = supplier.phone.replace(/[^0-9+]/g, "");
  return (
    <main className="admin-content fi-page">
      <StockHeader title={supplier.name} active="/dashboard/stock/suppliers" back={back} actions={actions}
        description="Thông tin liên hệ, nguyên liệu quán đã mua và các phiếu nhập từ nhà cung cấp này." />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Thông tin liên hệ">
        <dl className="st-facts">
          <div><dt>Trạng thái</dt><dd>{supplier.active ? <span className="st-status is-confirmed">Đang hợp tác</span> : <span className="st-status is-cancelled">Đã ngừng hợp tác</span>}</dd></div>
          <div><dt>Điện thoại</dt><dd>{supplier.phone ? <a className="fi-link" href={`tel:${tel}`}>{supplier.phone}</a> : <span className="st-muted">Chưa có</span>}</dd></div>
          <div><dt>Người liên hệ</dt><dd>{supplier.contact_name || <span className="st-muted">Chưa có</span>}</dd></div>
          <div><dt>Địa chỉ</dt><dd>{supplier.address || <span className="st-muted">Chưa có</span>}</dd></div>
          {supplier.note && <div className="st-fact-wide"><dt>Ghi chú</dt><dd className="st-fact-text">{supplier.note}</dd></div>}
        </dl>
      </section>
      <section className={`fi-kpis st-supplier-kpis${supplier.can_see_cost ? "" : " is-two"}`} aria-label="Tóm tắt mua hàng">
        <div className="fi-kpi"><span>Phiếu nhập đã xác nhận</span><strong>{confirmed.length}</strong><small>{supplier.ingredients.length} nguyên liệu khác nhau</small></div>
        {supplier.can_see_cost && <div className="fi-kpi"><span>Tổng tiền đã mua</span><strong><Money value={spent} /></strong><small>tính cả phí vận chuyển</small></div>}
        <div className="fi-kpi"><span>Nhập gần nhất</span><strong>{lastOn ? formatDay(lastOn) : "—"}</strong><small>{lastOn ? "theo ngày nhập trên phiếu" : "chưa có phiếu đã xác nhận"}</small></div>
      </section>
      <div className="st-grid">
        <section className="fi-card" aria-labelledby="st-supplied">
          <h2 className="fi-card-title" id="st-supplied">Nguyên liệu đã cung cấp</h2>
          {supplier.ingredients.length ? (
            <div className="fi-table-wrap"><table className="fi-table st-supplier-table">
              <thead><tr><th>Nguyên liệu</th><th className="is-num">Số lần</th><th>Nhập gần nhất</th>{supplier.can_see_cost && <th className="is-num">Giá lần gần nhất</th>}</tr></thead>
              <tbody>{supplier.ingredients.map((item) => (
                <tr key={item.id}>
                  <td><Link className="fi-link" href={`/dashboard/stock/ingredients/${item.id}`}>{item.name}</Link></td>
                  <td className="is-num">{item.receipts}</td>
                  <td className="st-nowrap">{formatDay(item.last_received_on)}</td>
                  {supplier.can_see_cost && <td className="is-num st-nowrap">{item.last_price !== null ? <><b><Money value={Number(item.last_price)} /></b><span className="st-per"> /{item.last_unit}</span></> : "—"}</td>}
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="fi-note">Chưa có phiếu nhập đã xác nhận nào từ nhà cung cấp này.</p>}
        </section>
        <section className="fi-card" aria-labelledby="st-history">
          <div className="st-card-head">
            <h2 className="fi-card-title" id="st-history">Lịch sử mua hàng</h2>
            {supplier.active && <Link className="ui-btn ui-btn-outline ui-btn-sm" href="/dashboard/stock/receipts?add=1">+ Tạo phiếu nhập</Link>}
          </div>
          {supplier.receipts.length ? (
            <div className="fi-table-wrap"><table className="fi-table st-supplier-table">
              <thead><tr><th>Phiếu</th><th>Ngày nhập</th>{supplier.can_see_cost && <th className="is-num">Tổng tiền</th>}<th>Trạng thái</th></tr></thead>
              <tbody>{supplier.receipts.map((receipt) => (
                <tr key={receipt.id}>
                  <td><Link className="fi-link" href={`/dashboard/stock/receipts/${receipt.id}`}>{receipt.code}</Link></td>
                  <td className="st-nowrap">{formatDay(receipt.received_on)}</td>
                  {supplier.can_see_cost && <td className="is-num st-nowrap">{receipt.total !== null ? <b><Money value={Number(receipt.total)} /></b> : "—"}</td>}
                  <td><span className={`st-status is-${receipt.status}`}>{isDocumentStatus(receipt.status) ? documentStatuses[receipt.status] : receipt.status}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="fi-note">Chưa có phiếu nhập nào.</p>}
        </section>
      </div>
    </main>
  );
}
