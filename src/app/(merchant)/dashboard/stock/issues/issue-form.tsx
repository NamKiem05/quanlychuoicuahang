"use client";

import { useActionState, useState } from "react";
import { issueKinds, isIssueKind, type IssueKind } from "@/lib/inventory";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import LineEditor, { type IngredientOption } from "../line-editor";
import { useStockDialog } from "../stock-dialog";
import WarehouseField, { type WarehouseChoice } from "../warehouse-field";
import { createIssue, type IssueFormState } from "./actions";

/** What each kind is for, and a reason that fits it. Spoiled and disposed goods are the store's loss. */
const kindDetails: Record<IssueKind, { note: string; example: string; loss: boolean }> = {
  internal_use: { note: "Dùng trong quán: bữa nhân viên, thử món, vệ sinh.", example: "Ví dụ: Bữa trưa nhân viên ca sáng", loss: false },
  production: { note: "Sơ chế, nấu nước dùng, làm nước sốt.", example: "Ví dụ: Nấu nồi nước dùng cho ca tối", loss: false },
  spoiled: { note: "Hỏng, hết hạn, không dùng được nữa.", example: "Ví dụ: Rau héo, thịt quá hạn", loss: true },
  disposal: { note: "Bỏ đi theo quyết định của quán.", example: "Ví dụ: Hủy lô hàng bị trả về", loss: true },
};

/** A stock issue in the dialog of the issue list: kind, date and reason, the lines with what stays in stock, then post (asks first). */
export default function IssueForm({ requestKey, options, today, kind, warehouses }: {
  requestKey: string; options: IngredientOption[]; today: string; kind: string; warehouses: WarehouseChoice[];
}) {
  const dialog = useStockDialog();
  const [state, action, pending] = useActionState<IssueFormState, FormData>(async (previous, data) => {
    const result = await createIssue(previous, data);
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });
  const [chosen, setChosen] = useState<IssueKind>(isIssueKind(kind) ? kind : "internal_use");
  const several = warehouses.length > 1;
  const [warehouse, setWarehouse] = useState((warehouses.find((item) => item.is_default) ?? warehouses[0])?.id ?? "");

  return (
    <form onSubmit={submitKeepingValues(action)} className="fi-card fi-form st-form st-sheet">
      <input type="hidden" name="request_key" value={requestKey} />

      <fieldset className="st-form-section is-first">
        <legend>Thông tin phiếu</legend>
        <div className="st-kinds" role="radiogroup" aria-label="Loại xuất">
          {(Object.keys(issueKinds) as IssueKind[]).map((value) => (
            <label key={value} className="st-kind">
              <input type="radio" name="kind" value={value} checked={chosen === value} onChange={() => setChosen(value)} required />
              <span className="st-kind-body">
                <b>{issueKinds[value]}</b>
                <small>{kindDetails[value].note}</small>
                {kindDetails[value].loss && <span className="st-kind-tag">Tính là hao hụt</span>}
              </span>
            </label>
          ))}
        </div>
        <div className="fi-fields st-fields-2 st-gap-top">
          <WarehouseField label="Xuất từ kho" warehouses={warehouses} value={warehouse} onChange={setWarehouse}
            hint="Tồn kho và giá vốn lấy theo kho này." />
          <label className="fi-field"><span>Ngày xuất</span><input type="date" name="issued_on" defaultValue={today} max={today} required /></label>
          <label className={several ? "fi-field is-wide" : "fi-field"}><span>Lý do</span>
            <input name="reason" required minLength={3} maxLength={250} placeholder={kindDetails[chosen].example} /></label>
        </div>
      </fieldset>

      <fieldset className="st-form-section">
        <legend>Nguyên liệu xuất</legend>
        <LineEditor options={options} withPrice={false} warehouseId={several ? warehouse : undefined} summary={({ lines, short }) => (
          <dl className="st-totals">
            <div><dt>Số nguyên liệu xuất</dt><dd>{lines}</dd></div>
            {short > 0 && <div><dt className="st-diff-minus">Vượt tồn kho</dt><dd className="st-diff-minus">{short} dòng</dd></div>}
            <p className="fi-hint">Hàng xuất được tính theo giá vốn bình quân lúc xuất, lấy lô gần hết hạn trước.</p>
          </dl>
        )} />
      </fieldset>

      {state.error && <p className="admin-error" role="alert">{state.error}</p>}
      <div className="fi-form-actions st-sheet-actions">
        <button type="submit" className="fi-button" disabled={pending}
          onClick={(event) => { if (!window.confirm("Ghi phiếu xuất? Tồn kho bị trừ ngay, phiếu đã ghi không sửa hay xóa được.")) event.preventDefault(); }}>
          {pending ? "Đang ghi…" : "Ghi phiếu xuất"}</button>
        <button type="button" className="fi-button is-ghost" onClick={() => dialog?.close()}>Hủy</button>
        <p className="fi-hint">Phiếu đã ghi không sửa hay xóa được.</p>
      </div>
    </form>
  );
}
