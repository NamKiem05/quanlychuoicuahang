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
  return (
    <main className="admin-content fi-page">
      <StockHeader title={supplier.name} active="/dashboard/stock/suppliers" back={back} actions={actions}
        description={supplier.active ? "Đang hợp tác" : "Đã ngừng hợp tác"} />
      {notice && <Toast message={notice.text} variant={notice.tone} />}
      <section className="fi-card" aria-label="Thông tin liên hệ">
        <dl className="st-facts">
          <div><dt>Điện thoại</dt><dd>{supplier.phone ? <a className="fi-link" href={`tel:${supplier.phone.replace(/[^0-9+]/g, "")}`}>{supplier.phone}</a> : "—"}</dd></div>
          <div><dt>Người liên hệ</dt><dd>{supplier.contact_name || "—"}</dd></div>
          <div><dt>Địa chỉ</dt><dd>{supplier.address || "—"}</dd></div>
        </dl>
        {supplier.note && <p className="fi-note st-gap-top">{supplier.note}</p>}
      </section>
      <div className="st-grid">
        <section className="fi-card" aria-labelledby="st-supplied">
          <h2 className="fi-card-title" id="st-supplied">Nguyên liệu đã cung cấp</h2>
          {supplier.ingredients.length ? (
            <ul className="st-list">{supplier.ingredients.map((item) => (
              <li key={item.id}>
                <Link className="fi-link" href={`/dashboard/stock/ingredients/${item.id}`}>{item.name}</Link>
                <small>{item.receipts} lần · gần nhất {formatDay(item.last_received_on)}{supplier.can_see_cost && item.last_price !== null ? <> · <Money value={Number(item.last_price)} />/{item.last_unit}</> : null}</small>
              </li>
            ))}</ul>
          ) : <p className="fi-note">Chưa có phiếu nhập đã xác nhận nào từ nhà cung cấp này.</p>}
        </section>
        <section className="fi-card" aria-labelledby="st-history">
          <h2 className="fi-card-title" id="st-history">Lịch sử mua hàng</h2>
          {supplier.receipts.length ? (
            <ul className="st-list">{supplier.receipts.map((receipt) => (
              <li key={receipt.id}>
                <span><Link className="fi-link" href={`/dashboard/stock/receipts/${receipt.id}`}>{receipt.code}</Link> <small>{formatDay(receipt.received_on)}</small></span>
                <span>{supplier.can_see_cost && receipt.total !== null && <Money value={Number(receipt.total)} />} <span className={`st-status is-${receipt.status}`}>{isDocumentStatus(receipt.status) ? documentStatuses[receipt.status] : receipt.status}</span></span>
              </li>
            ))}</ul>
          ) : <p className="fi-note">Chưa có phiếu nhập nào.</p>}
          <Link className="fi-link" href="/dashboard/stock/receipts?add=1">+ Tạo phiếu nhập</Link>
        </section>
      </div>
    </main>
  );
}
