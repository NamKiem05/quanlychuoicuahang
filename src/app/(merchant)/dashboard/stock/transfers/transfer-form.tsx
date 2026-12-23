"use client";

import { useActionState, useState } from "react";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import LineEditor, { type IngredientOption } from "../line-editor";
import { useStockDialog } from "../stock-dialog";
import WarehouseField, { type WarehouseChoice } from "../warehouse-field";
import { createTransfer, type TransferFormState } from "./actions";

/**
 * A transfer in the dialog of the transfer list: from and to (never the same), date and note, the lines
 * with the stock of the source warehouse, then post (asks first: it cannot be undone).
 */
export default function TransferForm({ requestKey, options, today, warehouses }: {
  requestKey: string; options: IngredientOption[]; today: string; warehouses: WarehouseChoice[];
}) {
  const dialog = useStockDialog();
  const [state, action, pending] = useActionState<TransferFormState, FormData>(async (previous, data) => {
    const result = await createTransfer(previous, data);
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });
  const first = (warehouses.find((item) => item.is_default) ?? warehouses[0])?.id ?? "";
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(warehouses.find((item) => item.id !== first)?.id ?? "");
  const pickFrom = (id: string) => {
    setFrom(id);
    if (id === to) setTo(warehouses.find((item) => item.id !== id)?.id ?? "");
  };
  const name = (id: string) => warehouses.find((item) => item.id === id)?.name ?? "";

  return (
    <form onSubmit={submitKeepingValues(action)} className="fi-card fi-form st-form st-sheet">
      <input type="hidden" name="request_key" value={requestKey} />

      <fieldset className="st-form-section is-first">
        <legend>Thông tin phiếu</legend>
        <div className="fi-fields st-fields-2">
          <WarehouseField label="Chuyển từ kho" name="from_warehouse_id" warehouses={warehouses} value={from} onChange={pickFrom} />
          <WarehouseField label="Đến kho" name="to_warehouse_id" warehouses={warehouses} value={to} onChange={setTo} exclude={from} />
          <label className="fi-field"><span>Ngày điều chuyển</span><input type="date" name="transferred_on" defaultValue={today} max={today} required /></label>
          <label className="fi-field"><span>Ghi chú <small>(không bắt buộc)</small></span>
            <input name="note" maxLength={500} placeholder="Ví dụ: Chuẩn bị cho ca tối" /></label>
        </div>
      </fieldset>

      <fieldset className="st-form-section">
        <legend>Nguyên liệu chuyển</legend>
        <LineEditor options={options} withPrice={false} warehouseId={from} summary={({ lines, short }) => (
          <dl className="st-totals">
            <div><dt>Số nguyên liệu chuyển</dt><dd>{lines}</dd></div>
            {short > 0 && <div><dt className="st-diff-minus">Vượt tồn kho {name(from)}</dt><dd className="st-diff-minus">{short} dòng</dd></div>}
            <p className="fi-hint">Hàng chuyển đi mang theo giá vốn bình quân của kho chuyển đi; tổng tồn và giá trị của quán không đổi.</p>
          </dl>
        )} />
      </fieldset>

      {state.error && <p className="admin-error" role="alert">{state.error}</p>}
      <div className="fi-form-actions st-sheet-actions">
        <button type="submit" className="fi-button" disabled={pending}
          onClick={(event) => { if (!window.confirm(`Ghi phiếu điều chuyển từ ${name(from)} sang ${name(to)}? Tồn hai kho đổi ngay, phiếu đã ghi không sửa hay xóa được.`)) event.preventDefault(); }}>
          {pending ? "Đang ghi…" : "Ghi phiếu điều chuyển"}</button>
        <button type="button" className="fi-button is-ghost" onClick={() => dialog?.close()}>Hủy</button>
        <p className="fi-hint">Chuyển nhầm thì lập phiếu điều chuyển ngược lại.</p>
      </div>
    </form>
  );
}
