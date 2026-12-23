"use client";

import { useMemo, useState } from "react";
import { formatQuantity, parseQuantity } from "@/lib/inventory";
import ConfirmSubmit from "../confirm-submit";
import { saveCount } from "./actions";

export type CountLine = { ingredient_id: string; ingredient: string; code: string; category: string; base_unit: string; counted_qty: number | null; system_qty: number };

/**
 * A count draft as one sheet: the date, one counted quantity per ingredient (an empty cell means
 * "not counted": that ingredient keeps its stock), the difference as it is typed, and a tally.
 * A search narrows long lists; hidden rows are still sent. The server checks every number again and
 * computes the differences against the stock at confirmation.
 */
export default function CountSheet({ id, countedOn, today, lines }: { id: string; countedOn: string; today: string; lines: CountLine[] }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map((line) => [line.ingredient_id, line.counted_qty === null ? "" : formatQuantity(line.counted_qty)])));
  const [search, setSearch] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);

  const rows = useMemo(() => lines.map((line) => {
    const text = values[line.ingredient_id] ?? "";
    const counted = text.trim() ? parseQuantity(text, { allowZero: true }) : null; // same rule as saveCount
    const invalid = Boolean(text.trim()) && counted === null;
    const diff = counted === null ? null : Number(counted) - Number(line.system_qty);
    return { line, text, invalid, diff };
  }), [lines, values]);
  const counted = rows.filter((row) => row.text.trim() && !row.invalid).length;
  const changed = rows.filter((row) => row.diff !== null && row.diff !== 0).length;
  const invalid = rows.filter((row) => row.invalid).length;
  const needle = search.trim().toLocaleLowerCase("vi");
  const shown = (row: (typeof rows)[number]) => (!onlyOpen || !row.text.trim())
    && (!needle || `${row.line.ingredient} ${row.line.code} ${row.line.category}`.toLocaleLowerCase("vi").includes(needle));
  const visible = rows.filter(shown).length;

  return (
    <form action={saveCount} className="fi-card fi-form st-form st-sheet">
      <input type="hidden" name="id" value={id} />

      <fieldset className="st-form-section is-first">
        <legend>Thông tin phiếu</legend>
        <div className="fi-fields st-fields-2">
          <label className="fi-field"><span>Ngày kiểm kê</span>
            <input type="date" name="counted_on" defaultValue={countedOn} max={today} required /></label>
        </div>
      </fieldset>

      <fieldset className="st-form-section">
        <legend>Số đếm thực tế</legend>
        <p className="fi-hint st-count-help">Nhập số đếm theo đơn vị tồn kho, số lẻ dùng dấu phẩy (ví dụ 1,5). Ô để trống là chưa đếm: nguyên liệu đó giữ nguyên tồn kho.</p>
        {lines.length > 8 && (
          <div className="st-count-tools">
            <label className="fi-search"><span className="fi-sr">Tìm nguyên liệu</span>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo tên, mã hoặc nhóm" autoComplete="off" /></label>
            <label className="st-check"><input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} />Chỉ hiện chưa đếm</label>
          </div>
        )}
        <div className="fi-table-wrap"><table className="st-lines st-count-table">
          <thead><tr>
            <th>Nguyên liệu</th><th className="is-num">Tồn hệ thống</th><th className="st-col-count">Số đếm thực tế</th><th className="is-num">Chênh lệch</th>
          </tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.line.ingredient_id} hidden={!shown(row)}>
              <td><b className="st-count-name">{row.line.ingredient}</b>
                <small>{row.line.code}{row.line.category ? ` · ${row.line.category}` : ""}</small></td>
              <td className="is-num" data-label="Tồn hệ thống">{formatQuantity(row.line.system_qty)} {row.line.base_unit}</td>
              <td className="st-count-cell">
                <span className={`st-group${row.invalid ? " is-invalid" : ""}`}>
                  <input name={`qty:${row.line.ingredient_id}`} inputMode="decimal" value={row.text} placeholder="Chưa đếm" aria-invalid={row.invalid || undefined}
                    aria-label={`Số đếm ${row.line.ingredient}`} onChange={(event) => setValues((current) => ({ ...current, [row.line.ingredient_id]: event.target.value }))} />
                  <span aria-hidden="true">{row.line.base_unit}</span>
                </span>
                {row.invalid && <small className="st-diff-minus">Số không hợp lệ</small>}
              </td>
              <td className="is-num" data-label="Chênh lệch">{row.diff === null
                ? <small>—</small>
                : <span className={row.diff > 0 ? "st-diff-plus" : row.diff < 0 ? "st-diff-minus" : "st-diff-zero"}>{row.diff > 0 ? "+" : ""}{formatQuantity(row.diff)} {row.line.base_unit}</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {visible === 0 && <p className="fi-note st-count-empty">{onlyOpen && !needle ? "Đã đếm hết các nguyên liệu trong phiếu." : "Không có nguyên liệu nào khớp."}</p>}
        <div className="st-line-tools is-end">
          <dl className="st-totals">
            <div><dt>Đã đếm</dt><dd>{counted}/{lines.length} nguyên liệu</dd></div>
            <div><dt>Có chênh lệch</dt><dd>{changed}</dd></div>
            {invalid > 0 && <div><dt className="st-diff-minus">Ô không hợp lệ</dt><dd className="st-diff-minus">{invalid}</dd></div>}
            <p className="fi-hint">Chênh lệch tính theo tồn hiện tại; khi xác nhận, hệ thống tính lại theo tồn lúc đó.</p>
          </dl>
        </div>
      </fieldset>

      <div className="fi-form-actions st-sheet-actions">
        <ConfirmSubmit name="intent" value="confirm" message="Xác nhận kiểm kê? Tồn kho của các nguyên liệu đã đếm được đưa về số đếm. Phiếu đã xác nhận không sửa được.">Lưu và xác nhận kiểm kê</ConfirmSubmit>
        <button type="submit" name="intent" value="draft" className="fi-button is-ghost">Lưu số đếm</button>
        <p className="fi-hint">Đếm chưa xong thì lưu số đếm, lần sau làm tiếp.</p>
      </div>
    </form>
  );
}
