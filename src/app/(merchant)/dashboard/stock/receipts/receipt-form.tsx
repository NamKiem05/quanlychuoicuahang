"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { formatVnd } from "@/lib/finance";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { MoneyInput } from "../../finance/expenses/expense-form";
import LineEditor, { type EditorLine, type IngredientOption } from "../line-editor";
import { useStockDialog } from "../stock-dialog";
import WarehouseField, { type WarehouseChoice } from "../warehouse-field";
import { saveReceipt, type ReceiptFormState } from "./actions";

export type ReceiptInitial = {
  id: string | null; requestKey: string | null; supplierId: string; warehouseId: string; receivedOn: string; shippingFee: number | null; note: string; lines: EditorLine[];
};

/**
 * A receipt draft in a dialog (new on the receipt list, edit on the draft page): who and when, the lines, the totals (goods + shipping), then "save
 * draft" or "save and confirm" (asks first: it cannot be undone). The totals shown are a preview;
 * the database computes the receipt's amounts again.
 */
export default function ReceiptForm({ initial, options, suppliers, today, warehouses }: {
  initial: ReceiptInitial; options: IngredientOption[]; suppliers: { id: string; name: string }[]; today: string; warehouses: WarehouseChoice[];
}) {
  const dialog = useStockDialog();
  const [state, action, pending] = useActionState<ReceiptFormState, FormData>(async (previous, data) => {
    const result = await saveReceipt(previous, data);
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });
  const [shipping, setShipping] = useState(initial.shippingFee ?? 0);
  const several = warehouses.length > 1;
  const [warehouse, setWarehouse] = useState(initial.warehouseId || (warehouses.find((item) => item.is_default) ?? warehouses[0])?.id || "");

  return (
    <form onSubmit={submitKeepingValues(action)} className="fi-card fi-form st-form st-sheet">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      {initial.requestKey && <input type="hidden" name="request_key" value={initial.requestKey} />}

      <fieldset className="st-form-section is-first">
        <legend>Thông tin phiếu</legend>
        <div className="fi-fields st-fields-2">
          <label className="fi-field"><span>Nhà cung cấp <small>(không bắt buộc)</small></span>
            <select name="supplier_id" defaultValue={initial.supplierId}>
              <option value="">Không ghi nhà cung cấp</option>
              {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
            </select>
            <small className="fi-hint">Chưa có trong danh sách? <Link className="fi-link" href="/dashboard/stock/suppliers?add=1">Thêm nhà cung cấp</Link></small></label>
          <label className="fi-field"><span>Ngày nhập</span><input type="date" name="received_on" defaultValue={initial.receivedOn} max={today} required /></label>
          <WarehouseField label="Nhập vào kho" warehouses={warehouses} value={warehouse} onChange={setWarehouse} />
          <label className={several ? "fi-field" : "fi-field is-wide"}><span>Ghi chú <small>(không bắt buộc)</small></span>
            <input name="note" defaultValue={initial.note} maxLength={500} placeholder="Số hóa đơn, người giao hàng…" /></label>
        </div>
      </fieldset>

      <fieldset className="st-form-section">
        <legend>Nguyên liệu nhập</legend>
        <LineEditor options={options} withPrice initial={initial.lines} warehouseId={several ? warehouse : undefined} summary={({ goods }) => (
          <dl className="st-totals">
            <div><dt>Tiền hàng</dt><dd>{formatVnd(goods)}</dd></div>
            <div className="has-field"><dt><label htmlFor="st-shipping">Phí vận chuyển</label></dt>
              <dd><MoneyInput id="st-shipping" name="shipping_fee" defaultValue={initial.shippingFee} onValueChange={setShipping} /></dd></div>
            <div className="is-total"><dt>Tổng phiếu</dt><dd>{formatVnd(goods + shipping)}</dd></div>
            <p className="fi-hint">Phí vận chuyển được chia vào giá vốn từng dòng theo thành tiền.</p>
          </dl>
        )} />
      </fieldset>

      {state.error && <p className="admin-error" role="alert">{state.error}</p>}
      <div className="fi-form-actions st-sheet-actions">
        <button type="submit" name="intent" value="confirm" className="fi-button" disabled={pending}
          onClick={(event) => { if (!window.confirm("Xác nhận nhập kho? Tồn kho và giá vốn được cập nhật ngay, phiếu đã xác nhận không sửa hay xóa được.")) event.preventDefault(); }}>
          {pending ? "Đang lưu…" : "Lưu và xác nhận nhập kho"}</button>
        <button type="submit" name="intent" value="draft" className="fi-button is-ghost" disabled={pending}>Lưu nháp</button>
        <button type="button" className="fi-button is-ghost" onClick={() => dialog?.close()}>Hủy</button>
        <p className="fi-hint">Phiếu đã xác nhận không sửa được. Chưa chắc thì lưu nháp.</p>
      </div>
    </form>
  );
}
