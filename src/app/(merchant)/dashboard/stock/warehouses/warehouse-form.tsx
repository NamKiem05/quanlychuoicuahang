"use client";

import { useActionState } from "react";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { useStockDialog } from "../stock-dialog";
import { saveWarehouse, type WarehouseFormState } from "./actions";

/** Adds a warehouse or renames one, in the dialog of the warehouse list (owner only). */
export default function WarehouseForm({ id, name }: { id?: string; name?: string }) {
  const dialog = useStockDialog();
  const [state, action, pending] = useActionState<WarehouseFormState, FormData>(async (previous, data) => {
    const result = await saveWarehouse(previous, data);
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });

  return (
    <form onSubmit={submitKeepingValues(action)} className="fi-card fi-form st-form">
      {id && <input type="hidden" name="id" value={id} />}
      <div className="fi-fields">
        <label className="fi-field is-wide"><span>Tên kho</span>
          <input name="name" defaultValue={name} required minLength={2} maxLength={80} placeholder="Ví dụ: Quầy bếp, Kho lạnh, Quầy pha chế" autoComplete="off" /></label>
      </div>
      {state.error && <p className="admin-error" role="alert">{state.error}</p>}
      <div className="fi-form-actions">
        <button type="submit" className="fi-button" disabled={pending}>{pending ? "Đang lưu…" : id ? "Lưu tên kho" : "Thêm kho"}</button>
        <button type="button" className="fi-button is-ghost" onClick={() => dialog?.close()}>Hủy</button>
      </div>
    </form>
  );
}
