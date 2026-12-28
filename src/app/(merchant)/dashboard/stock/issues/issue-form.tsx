"use client";

import { useActionState, useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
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
    <form onSubmit={submitKeepingValues(action)} className="sk-form">
      <input type="hidden" name="request_key" value={requestKey} />

      <fieldset className="sk-section is-first">
        <legend>Thông tin phiếu</legend>
        <div className="sk-kinds" role="radiogroup" aria-label="Loại xuất">
          {(Object.keys(issueKinds) as IssueKind[]).map((value) => (
            <label key={value} className="sk-kind">
              <input type="radio" name="kind" value={value} checked={chosen === value} onChange={() => setChosen(value)} required />
              <span className="sk-kind-body">
                <b>{issueKinds[value]}</b>
                <small>{kindDetails[value].note}</small>
                {kindDetails[value].loss && <span className="ui-badge ui-badge-danger">Tính là hao hụt</span>}
              </span>
            </label>
          ))}
        </div>
        <div className="ui-form-grid sk-gap-top">
          <WarehouseField label="Xuất từ kho" warehouses={warehouses} value={warehouse} onChange={setWarehouse}
            hint="Tồn kho và giá vốn lấy theo kho này." />
          <label className="ui-field"><span>Ngày xuất</span><input className="ui-input" type="date" name="issued_on" defaultValue={today} max={today} required /></label>
          <label className={several ? "ui-field ui-span-full" : "ui-field"}><span>Lý do</span>
            <input className="ui-input" name="reason" required minLength={3} maxLength={250} placeholder={kindDetails[chosen].example} /></label>
        </div>
      </fieldset>

      <fieldset className="sk-section">
        <legend>Nguyên liệu xuất</legend>
        <LineEditor options={options} withPrice={false} warehouseId={several ? warehouse : undefined} summary={({ lines, short }) => (
          <dl className="sk-totals">
            <div><dt>Số nguyên liệu xuất</dt><dd>{lines}</dd></div>
            {short > 0 && <div><dt className="sk-diff-minus">Vượt tồn kho</dt><dd className="sk-diff-minus">{short} dòng</dd></div>}
            <p className="ui-hint">Hàng xuất được tính theo giá vốn bình quân lúc xuất, lấy lô gần hết hạn trước.</p>
          </dl>
        )} />
      </fieldset>

      {state.error && <p className="ui-alert ui-alert-danger" role="alert">{state.error}</p>}
      <div className="ui-form-actions sk-form-foot">
        <ConfirmSubmit className="ui-btn ui-btn-primary" disabled={pending} confirmLabel="Ghi phiếu xuất"
          message="Ghi phiếu xuất? Tồn kho bị trừ ngay, phiếu đã ghi không sửa hay xóa được.">{pending ? "Đang ghi…" : "Ghi phiếu xuất"}</ConfirmSubmit>
        <button type="button" className="ui-btn" onClick={() => dialog?.close()}>Hủy</button>
        <p className="ui-hint">Phiếu đã ghi không sửa hay xóa được.</p>
      </div>
    </form>
  );
}
