"use client";

import { useMemo, useState, type ReactNode } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { formatMoneyInput, formatVnd } from "@/lib/finance";
import { formatQuantity, parseQuantity } from "@/lib/inventory";

export type IngredientOption = {
  id: string; code: string; name: string; category: string; base_unit: string; purchase_unit: string | null;
  purchase_factor: number | null; qty: number; reference_price: number | null;
  /** Stock in each warehouse that holds some (202612240003). */
  stock?: Record<string, number>;
};
export type EditorLine = { ingredient_id: string; unit: "base" | "purchase"; quantity: string; unit_price?: string; expiry_date?: string };

/** What a sheet shows under the lines: goods amount (receipts), filled lines, issue lines over the stock. */
export type LineTotals = { goods: number; lines: number; short: number };

type Row = EditorLine & { key: number };
let nextKey = 1;
const blank = (): Row => ({ key: nextKey++, ingredient_id: "", unit: "base", quantity: "", unit_price: "", expiry_date: "" });

/**
 * Lines of a receipt (withPrice: unit price per chosen unit, expiry date) or of an issue (stock shown,
 * a warning when a line asks for more than there is). Sent as JSON in a hidden field `lines`; the
 * server checks every line again and the database decides. `summary` draws the totals beside
 * "Thêm dòng". An issue also shows what each ingredient keeps once the lines are taken out.
 * With `warehouseId` the stock shown is that warehouse's (issues and transfers take from it), else the store's.
 */
export default function LineEditor({ options, withPrice, initial, summary, warehouseId }: {
  options: IngredientOption[]; withPrice: boolean; initial?: EditorLine[]; summary?: (totals: LineTotals) => ReactNode; warehouseId?: string;
}) {
  const stockOf = (option: IngredientOption) => warehouseId ? Number(option.stock?.[warehouseId] ?? 0) : Number(option.qty);
  const [rows, setRows] = useState<Row[]>(() => initial?.length ? initial.map((line) => ({ ...line, key: nextKey++ })) : [blank()]);
  const byId = useMemo(() => new Map(options.map((option) => [option.id, option])), [options]);
  const groups = useMemo(() => {
    const map = new Map<string, IngredientOption[]>();
    for (const option of options) map.set(option.category || "Chưa phân nhóm", [...(map.get(option.category || "Chưa phân nhóm") ?? []), option]);
    return [...map.entries()];
  }, [options]);

  const update = (key: number, change: Partial<EditorLine>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...change } : row));
  const payload = JSON.stringify(rows.filter((row) => row.ingredient_id || row.quantity).map((row) => withPrice
    ? { ingredient_id: row.ingredient_id, unit: row.unit, quantity: row.quantity, unit_price: (row.unit_price ?? "").replace(/\D/g, ""), expiry_date: row.expiry_date ?? "" }
    : { ingredient_id: row.ingredient_id, unit: row.unit, quantity: row.quantity }));

  const computed = rows.map((row) => {
    const option = byId.get(row.ingredient_id);
    const quantity = Number(parseQuantity(row.quantity) ?? 0);
    const factor = row.unit === "purchase" && option?.purchase_factor ? Number(option.purchase_factor) : 1;
    const baseQuantity = quantity * factor;
    const amount = withPrice ? quantity * Number((row.unit_price ?? "").replace(/\D/g, "") || 0) : 0;
    // Asked for the same ingredient on several issue lines counts together.
    const asked = withPrice ? 0 : rows.filter((other) => other.ingredient_id === row.ingredient_id).reduce((sum, other) => {
      const otherFactor = other.unit === "purchase" && option?.purchase_factor ? Number(option.purchase_factor) : 1;
      return sum + Number(parseQuantity(other.quantity) ?? 0) * otherFactor;
    }, 0);
    const remaining = !withPrice && option ? stockOf(option) - asked : null;
    return { row, option, baseQuantity, amount, remaining, short: remaining !== null && remaining < 0, badQuantity: Boolean(row.quantity.trim()) && !parseQuantity(row.quantity) };
  });
  const totals: LineTotals = {
    goods: computed.reduce((sum, line) => sum + line.amount, 0),
    lines: computed.filter((line) => line.option && line.baseQuantity > 0).length,
    short: computed.filter((line) => line.short).length,
  };

  return (
    <div>
      <input type="hidden" name="lines" value={payload} />
      <div className="ui-table-wrap"><table className={`ui-table sk-lines${withPrice ? "" : " sk-issue-lines"}`}>
        <thead><tr>
          <th className="sk-col-ingredient">Nguyên liệu</th><th className="sk-col-qty">Số lượng</th><th className="sk-col-unit">Đơn vị</th>
          {withPrice && <><th className="sk-col-price">Đơn giá</th><th className="sk-col-date">Hạn sử dụng</th><th className="ui-num">Thành tiền</th></>}
          {!withPrice && <th className="ui-num sk-col-left">Còn lại sau xuất</th>}
          <th><span className="sr-only">Xóa dòng</span></th>
        </tr></thead>
        <tbody>{computed.map(({ row, option, baseQuantity, amount, remaining, short, badQuantity }, index) => (
          <tr key={row.key}>
            <td>
              <select className="ui-select" aria-label={`Nguyên liệu dòng ${index + 1}`} value={row.ingredient_id} required={rows.length === 1 || Boolean(row.quantity)}
                onChange={(event) => {
                  const chosen = byId.get(event.target.value);
                  const unit = chosen?.purchase_unit ? (withPrice ? "purchase" : row.unit) : "base";
                  const price = withPrice && chosen?.reference_price !== null && chosen?.reference_price !== undefined && !row.unit_price
                    ? formatMoneyInput(unit === "purchase" ? Number(chosen.reference_price) : Math.round(Number(chosen.reference_price) / (chosen.purchase_factor ? Number(chosen.purchase_factor) : 1)))
                    : row.unit_price;
                  update(row.key, { ingredient_id: event.target.value, unit, unit_price: price });
                }}>
                <option value="">Chọn nguyên liệu…</option>
                {groups.map(([group, items]) => (
                  <optgroup key={group} label={group}>{items.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.code})</option>)}</optgroup>
                ))}
              </select>
              {option && <small>Tồn: {formatQuantity(stockOf(option))} {option.base_unit}</small>}
              {short && <small className="sk-diff-minus" role="alert">Vượt quá tồn kho hiện có.</small>}
            </td>
            <td data-label="Số lượng">
              <input className="ui-input" aria-label={`Số lượng dòng ${index + 1}`} inputMode="decimal" value={row.quantity} placeholder="0" aria-invalid={badQuantity || undefined}
                onChange={(event) => update(row.key, { quantity: event.target.value })} />
              {option && row.unit === "purchase" && baseQuantity > 0 && <small>= {formatQuantity(baseQuantity)} {option.base_unit}</small>}
              {badQuantity && <small className="sk-diff-minus">Số không hợp lệ</small>}
            </td>
            <td data-label="Đơn vị">
              <select className="ui-select" aria-label={`Đơn vị dòng ${index + 1}`} value={row.unit} disabled={!option?.purchase_unit}
                onChange={(event) => update(row.key, { unit: event.target.value === "purchase" ? "purchase" : "base" })}>
                <option value="base">{option?.base_unit ?? "—"}</option>
                {option?.purchase_unit && <option value="purchase">{option.purchase_unit}</option>}
              </select>
            </td>
            {withPrice && <>
              <td data-label="Đơn giá">
                <span className="ui-group" data-align="end">
                  <input aria-label={`Đơn giá dòng ${index + 1}`} inputMode="numeric" value={row.unit_price ?? ""} placeholder="0"
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, "").slice(0, 11);
                      update(row.key, { unit_price: digits ? Number(digits).toLocaleString("vi-VN") : "" });
                    }} />
                  <span aria-hidden="true">đ</span>
                </span>
                {option && <small>/{row.unit === "purchase" ? option.purchase_unit : option.base_unit}</small>}
              </td>
              <td data-label="Hạn sử dụng"><input className="ui-input" type="date" aria-label={`Hạn sử dụng dòng ${index + 1}`} value={row.expiry_date ?? ""} onChange={(event) => update(row.key, { expiry_date: event.target.value })} /></td>
              <td className="ui-num" data-label="Thành tiền">{formatVnd(amount)}</td>
            </>}
            {!withPrice && <td className="ui-num" data-label="Còn lại sau xuất">{remaining === null ? <small>—</small>
              : <span className={remaining < 0 ? "sk-diff-minus" : undefined}>{formatQuantity(remaining)} {option?.base_unit}</span>}</td>}
            <td>{rows.length > 1 && <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={`Xóa dòng ${index + 1}`} title="Xóa dòng"
              onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}><SidebarIcon name="trash" /></button>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <div className="sk-line-tools">
        <button type="button" className="ui-btn" disabled={rows.length >= 200} onClick={() => setRows((current) => [...current, blank()])}>
          <SidebarIcon name="plus" />Thêm dòng</button>
        {summary?.(totals)}
      </div>
      {!options.length && <p className="ui-alert ui-alert-warning">Chưa có nguyên liệu đang dùng nào. Hãy thêm nguyên liệu trước.</p>}
    </div>
  );
}
