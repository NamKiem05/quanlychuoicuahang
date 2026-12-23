"use client";

import { useActionState, useMemo, useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { formatVnd } from "@/lib/finance";
import { commonUnits, costSourceLabel, foodCostPercent, formatQuantity, formatUnitCost, maxRecipeLines, parseQuantity, parseWaste, withWaste, type RecipeEditorLine } from "@/lib/inventory";
import { submitKeepingValues } from "@/lib/submit-keeping-values";
import { useStockDialog } from "../stock-dialog";
import { saveRecipe, type RecipeFormState } from "./actions";

/** What a line can use: "i:<id>" ingredients and "p:<id>" preps, with the cost of one unit (owner only). */
export type RecipeOption = { ref: string; name: string; group: string; unit: string; unitCost: number | null; source: string | null; inactive?: boolean };

export type RecipeTarget =
  | { kind: "dish"; productId: string; sellingPrice: number }
  | { kind: "prep"; id: string | null; requestKey: string | null };

export type RecipeInitial = { name: string; yieldQty: string; yieldUnit: string; note: string; version: number | null; lines: RecipeEditorLine[] };

type Row = RecipeEditorLine & { key: number };
let nextKey = 1;
const blank = (): Row => ({ key: nextKey++, ref: "", quantity: "", waste_pct: "" });

/**
 * Recipe editor in a dialog: quantities in the unit of each ingredient (or of the prep's yield), a
 * waste percentage, and for the owner the cost of each line and of the recipe as typed (a preview:
 * the database computes the cost again from the current average costs).
 */
export default function RecipeForm({ target, initial, options, canSeeCost }: {
  target: RecipeTarget; initial: RecipeInitial; options: RecipeOption[]; canSeeCost: boolean;
}) {
  const dialog = useStockDialog();
  const [state, action, pending] = useActionState<RecipeFormState, FormData>(async (previous, data) => {
    const result = await saveRecipe(previous, data);
    if (result.saved) dialog?.saved(result.saved);
    return result;
  }, { error: null });
  const [rows, setRows] = useState<Row[]>(() => initial.lines.length ? initial.lines.map((line) => ({ ...line, key: nextKey++ })) : [blank()]);
  const [yieldQty, setYieldQty] = useState(initial.yieldQty);
  const [yieldUnit, setYieldUnit] = useState(initial.yieldUnit);

  const byRef = useMemo(() => new Map(options.map((option) => [option.ref, option])), [options]);
  const groups = useMemo(() => {
    const map = new Map<string, RecipeOption[]>();
    for (const option of options) map.set(option.group, [...(map.get(option.group) ?? []), option]);
    return [...map.entries()];
  }, [options]);
  const update = (key: number, change: Partial<RecipeEditorLine>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...change } : row));

  const computed = rows.map((row) => {
    const option = byRef.get(row.ref);
    const quantityText = parseQuantity(row.quantity, { max: 1_000_000 });
    const wasteText = parseWaste(row.waste_pct);
    const used = quantityText && wasteText !== null ? withWaste(Number(quantityText), Number(wasteText)) : null;
    const cost = used !== null && option?.unitCost !== null && option?.unitCost !== undefined ? used * option.unitCost : null;
    return { row, option, used, cost, badQuantity: Boolean(row.quantity.trim()) && !quantityText, badWaste: wasteText === null };
  });
  const filled = computed.filter((line) => line.option && line.used !== null);
  const missing = filled.filter((line) => line.cost === null).length;
  const total = filled.reduce((sum, line) => sum + (line.cost ?? 0), 0);
  const payload = JSON.stringify(rows.map(({ ref, quantity, waste_pct }) => ({ ref, quantity, waste_pct })));
  const yieldNumber = Number(parseQuantity(yieldQty, { max: 1_000_000 }) ?? 0);
  const percent = target.kind === "dish" && !missing ? foodCostPercent(Math.round(total), target.sellingPrice) : null;

  return (
    <form onSubmit={submitKeepingValues(action)} className="fi-card fi-form st-form st-sheet">
      <input type="hidden" name="lines" value={payload} />
      {initial.version !== null && <input type="hidden" name="version" value={initial.version} />}
      {target.kind === "dish" ? <input type="hidden" name="product_id" value={target.productId} />
        : target.id ? <input type="hidden" name="id" value={target.id} />
        : <input type="hidden" name="request_key" value={target.requestKey ?? ""} />}

      {target.kind === "prep" && (
        <fieldset className="st-form-section is-first">
          <legend>Bán thành phẩm</legend>
          <div className="fi-fields st-fields-2">
            <label className="fi-field is-wide"><span>Tên</span>
              <input name="name" defaultValue={initial.name} required minLength={2} maxLength={120} placeholder="Ví dụ: Nước dùng bò" /></label>
            <label className="fi-field"><span>Sản lượng mỗi mẻ</span>
              <input name="yield_qty" inputMode="decimal" value={yieldQty} onChange={(event) => setYieldQty(event.target.value)} required placeholder="10" /></label>
            <label className="fi-field"><span>Đơn vị sản lượng</span>
              <input name="yield_unit" list="st-yield-units" value={yieldUnit} onChange={(event) => setYieldUnit(event.target.value)} required maxLength={20} placeholder="lít" />
              <datalist id="st-yield-units">{["lít", "ml", "kg", "g", "phần", "hộp"].concat(commonUnits.filter((unit) => !["lít", "ml", "kg", "g", "hộp"].includes(unit))).map((unit) => <option key={unit} value={unit} />)}</datalist></label>
          </div>
          <p className="fi-hint st-section-hint">Ghi nguyên liệu cho một mẻ. Món dùng bán thành phẩm theo {yieldUnit.trim() || "đơn vị này"}, giá vốn chia theo sản lượng.</p>
        </fieldset>
      )}

      <fieldset className={`st-form-section${target.kind === "dish" ? " is-first" : ""}`}>
        <legend>{target.kind === "dish" ? "Định lượng cho 1 phần" : "Nguyên liệu cho 1 mẻ"}</legend>
        <p className="fi-hint st-count-help">Định lượng theo đơn vị tồn kho của nguyên liệu. Hao hụt là phần bỏ đi khi sơ chế: 100 g với hao hụt 10% tính 110 g.</p>
        <div className="fi-table-wrap"><table className="st-lines st-recipe-lines">
          <thead><tr>
            <th className="st-col-ingredient">Nguyên liệu</th><th className="st-col-qty">Định lượng</th><th className="st-col-waste">Hao hụt</th>
            <th className="is-num st-col-left">Tính vào giá vốn</th>{canSeeCost && <th className="is-num">Thành tiền</th>}
            <th><span className="fi-sr">Xóa dòng</span></th>
          </tr></thead>
          <tbody>{computed.map(({ row, option, used, cost, badQuantity, badWaste }, index) => (
            <tr key={row.key}>
              <td>
                <select aria-label={`Nguyên liệu dòng ${index + 1}`} value={row.ref} onChange={(event) => update(row.key, { ref: event.target.value })}>
                  <option value="">Chọn nguyên liệu…</option>
                  {groups.map(([group, items]) => (
                    <optgroup key={group} label={group}>{items.map((item) => (
                      <option key={item.ref} value={item.ref}>{item.name}{item.inactive ? " (ngừng dùng)" : ""}</option>
                    ))}</optgroup>
                  ))}
                </select>
                {option && canSeeCost && <small>{option.unitCost === null ? <span className="st-diff-minus">Chưa có giá</span>
                  : `${formatUnitCost(option.unitCost, option.unit)} · ${costSourceLabel(option.source)}`}</small>}
              </td>
              <td data-label="Định lượng">
                <span className={`st-group${badQuantity ? " is-invalid" : ""}`}>
                  <input aria-label={`Định lượng dòng ${index + 1}`} inputMode="decimal" value={row.quantity} placeholder="0" aria-invalid={badQuantity || undefined}
                    onChange={(event) => update(row.key, { quantity: event.target.value })} />
                  <span aria-hidden="true">{option?.unit ?? ""}</span>
                </span>
                {badQuantity && <small className="st-diff-minus">Số không hợp lệ</small>}
              </td>
              <td data-label="Hao hụt">
                <span className={`st-group${badWaste ? " is-invalid" : ""}`}>
                  <input aria-label={`Hao hụt dòng ${index + 1}`} inputMode="decimal" value={row.waste_pct} placeholder="0" aria-invalid={badWaste || undefined}
                    onChange={(event) => update(row.key, { waste_pct: event.target.value })} />
                  <span aria-hidden="true">%</span>
                </span>
                {badWaste && <small className="st-diff-minus">0–99,99%</small>}
              </td>
              <td className="is-num" data-label="Tính vào giá vốn">{used === null || !option ? <small>—</small> : `${formatQuantity(used)} ${option.unit}`}</td>
              {canSeeCost && <td className="is-num" data-label="Thành tiền">{cost === null ? <small>—</small> : formatVnd(Math.round(cost))}</td>}
              <td>{rows.length > 1 && <button type="button" className="st-icon-button" aria-label={`Xóa dòng ${index + 1}`} title="Xóa dòng"
                onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}><SidebarIcon name="trash" /></button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <div className="st-line-tools">
          <button type="button" className="st-add-line" disabled={rows.length >= maxRecipeLines} onClick={() => setRows((current) => [...current, blank()])}>
            <SidebarIcon name="plus" />Thêm dòng</button>
          <dl className="st-totals">
            <div><dt>Số nguyên liệu</dt><dd>{filled.length}</dd></div>
            {canSeeCost && <>
              <div className="is-total"><dt>{target.kind === "dish" ? "Giá vốn 1 phần" : "Giá vốn 1 mẻ"}</dt>
                <dd>{missing ? <span className="st-diff-minus">Thiếu giá {missing} dòng</span> : formatVnd(Math.round(total))}</dd></div>
              {target.kind === "prep" && !missing && yieldNumber > 0 && <div><dt>Giá vốn 1 {yieldUnit.trim() || "đơn vị"}</dt><dd>{formatVnd(Math.round(total / yieldNumber))}</dd></div>}
              {target.kind === "dish" && <div><dt>Giá bán</dt><dd>{formatVnd(target.sellingPrice)}</dd></div>}
              {percent !== null && <div><dt>Tỷ lệ giá vốn</dt><dd>{percent.toLocaleString("vi-VN")}%</dd></div>}
            </>}
            <p className="fi-hint">{canSeeCost ? "Số xem trước theo giá hiện tại; giá vốn được tính lại mỗi khi giá nguyên liệu đổi." : "Mỗi lần lưu là một phiên bản mới của công thức."}</p>
          </dl>
        </div>
      </fieldset>

      <fieldset className="st-form-section">
        <legend>Ghi chú</legend>
        <label className="fi-field"><span className="fi-sr">Ghi chú</span>
          <textarea name="note" rows={2} maxLength={500} defaultValue={initial.note} placeholder="Cách làm, lưu ý cho bếp (không bắt buộc)" /></label>
      </fieldset>

      {state.error && <p className="admin-error" role="alert">{state.error}</p>}
      <div className="fi-form-actions st-sheet-actions">
        <button type="submit" className="fi-button" disabled={pending}>{pending ? "Đang lưu…" : "Lưu công thức"}</button>
        <button type="button" className="fi-button is-ghost" onClick={() => dialog?.close()}>Hủy</button>
        <p className="fi-hint">Mỗi lần lưu có thay đổi là một phiên bản mới, ghi người sửa.</p>
      </div>
    </form>
  );
}
