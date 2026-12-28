"use client";

import { useActionState } from "react";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { useStockDialog } from "../stock-dialog";
import WarehouseField, { type WarehouseChoice } from "../warehouse-field";
import { startCount, type CountStartState } from "./actions";

/** Starts a stock-take sheet in the dialog of the count list; the new sheet then opens for counting. */
export default function CountStartForm({ requestKey, categories, warehouses }: { requestKey: string; categories: string[]; warehouses: WarehouseChoice[] }) {
  const dialog = useStockDialog();
  const [state, action, pending] = useActionState<CountStartState, FormData>(async (previous, data) => {
    const result = await startCount(previous, data);
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });

  return (
    <form onSubmit={submitKeepingValues(action)} className="sk-form">
      <input type="hidden" name="request_key" value={requestKey} />
      <div className="ui-form-grid">
        <WarehouseField label="Kho cần kiểm" warehouses={warehouses} hint="Mỗi phiếu kiểm một kho; số trên hệ thống là tồn của kho này." />
        <label className="ui-field"><span>Nguyên liệu cần đếm</span>
          <select className="ui-select" name="category" defaultValue="">
            <option value="">Tất cả nguyên liệu đang dùng</option>
            {categories.map((name) => <option key={name} value={name}>Nhóm {name}</option>)}
          </select></label>
        <label className={warehouses.length > 1 ? "ui-field ui-span-full" : "ui-field"}><span>Ghi chú <small>(không bắt buộc)</small></span>
          <input className="ui-input" name="note" maxLength={500} placeholder="Ví dụ: Kiểm cuối tháng 12" /></label>
      </div>
      <p className="ui-hint sk-section-hint">Phiếu ghi sẵn tồn kho trên hệ thống lúc tạo. Bạn đếm và lưu dần trên trang phiếu, xác nhận khi đếm xong.</p>
      {state.error && <p className="ui-alert ui-alert-danger" role="alert">{state.error}</p>}
      <div className="ui-form-actions sk-form-foot">
        <button type="submit" className="ui-btn ui-btn-primary" disabled={pending}>{pending ? "Đang tạo…" : "Tạo phiếu kiểm kê"}</button>
        <button type="button" className="ui-btn" onClick={() => dialog?.close()}>Hủy</button>
      </div>
    </form>
  );
}
