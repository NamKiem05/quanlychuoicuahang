"use client";

import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { useActionState } from "react";
import { useStockDialog } from "../stock-dialog";
import { saveSupplier, type SupplierFormState } from "./actions";

export type SupplierInitial = { id: string | null; name: string; phone: string; address: string; contactName: string; note: string };

export default function SupplierForm({ initial }: { initial: SupplierInitial }) {
  const dialog = useStockDialog();
  const [state, action, pending] = useActionState<SupplierFormState, FormData>(async (previous, data) => {
    const result = await saveSupplier(previous, data);
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });
  return (
    <form onSubmit={submitKeepingValues(action)} className="fi-card fi-form">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <div className="fi-fields st-fields-2">
        <label className="fi-field is-wide"><span>Tên nhà cung cấp</span>
          <input name="name" defaultValue={initial.name} required minLength={2} maxLength={120} placeholder="Ví dụ: Chợ đầu mối Bình Điền – sạp cô Lan" /></label>
        <label className="fi-field"><span>Số điện thoại <small>(không bắt buộc)</small></span>
          <input name="phone" type="tel" defaultValue={initial.phone} maxLength={20} placeholder="0901 234 567" /></label>
        <label className="fi-field"><span>Người liên hệ <small>(không bắt buộc)</small></span>
          <input name="contact_name" defaultValue={initial.contactName} maxLength={80} /></label>
        <label className="fi-field is-wide"><span>Địa chỉ <small>(không bắt buộc)</small></span>
          <input name="address" defaultValue={initial.address} maxLength={250} /></label>
        <label className="fi-field is-wide"><span>Ghi chú <small>(không bắt buộc)</small></span>
          <textarea name="note" defaultValue={initial.note} maxLength={500} rows={2} placeholder="Giờ giao hàng, điều kiện thanh toán…" /></label>
      </div>
      {state.error && <p className="admin-error" role="alert">{state.error}</p>}
      <div className="fi-form-actions">
        <button type="submit" className="fi-button" disabled={pending}>{pending ? "Đang lưu…" : initial.id ? "Lưu thay đổi" : "Thêm nhà cung cấp"}</button>
        <button type="button" className="fi-button is-ghost" onClick={() => dialog?.close()}>Hủy</button>
      </div>
    </form>
  );
}
