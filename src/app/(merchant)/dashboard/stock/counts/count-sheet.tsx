"use client";

import { useMemo, useState } from "react";
import { formatQuantity, parseQuantity } from "@/lib/inventory";
import ConfirmSubmit from "@/components/ui/confirm-submit";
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
    <form action={saveCount} className="ui-card sk-form">
      <input type="hidden" name="id" value={id} />

      <fieldset className="sk-section is-first">
        <legend>Thông tin phiếu</legend>
        <div className="ui-form-grid">
          <label className="ui-field"><span>Ngày kiểm kê</span>
            <input className="ui-input" type="date" name="counted_on" defaultValue={countedOn} max={today} required /></label>
        </div>
      </fieldset>

      <fieldset className="sk-section">
        <legend>Số đếm thực tế</legend>
        <p className="ui-hint sk-count-help">Nhập số đếm theo đơn vị tồn kho, số lẻ dùng dấu phẩy (ví dụ 1,5). Ô để trống là chưa đếm: nguyên liệu đó giữ nguyên tồn kho.</p>
        {lines.length > 8 && (
          <div className="sk-count-tools">
            <label className="sk-search"><span className="sr-only">Tìm nguyên liệu</span>
              <input className="ui-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo tên, mã hoặc nhóm" autoComplete="off" /></label>
            <label className="sk-check"><input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} />Chỉ hiện chưa đếm</label>
          </div>
        )}
        <div className="ui-table-wrap"><table className="ui-table sk-lines sk-count-table">
          <thead><tr>
            <th>Nguyên liệu</th><th className="ui-num">Tồn hệ thống</th><th className="sk-col-count">Số đếm thực tế</th><th className="ui-num">Chênh lệch</th>
          </tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.line.ingredient_id} hidden={!shown(row)}>
              <td><b className="sk-count-name">{row.line.ingredient}</b>
                <small>{row.line.code}{row.line.category ? ` · ${row.line.category}` : ""}</small></td>
              <td className="ui-num" data-label="Tồn hệ thống">{formatQuantity(row.line.system_qty)} {row.line.base_unit}</td>
              <td className="sk-count-cell">
                <span className={`ui-group${row.invalid ? " is-invalid" : ""}`}>
                  <input name={`qty:${row.line.ingredient_id}`} inputMode="decimal" value={row.text} placeholder="Chưa đếm" aria-invalid={row.invalid || undefined}
                    aria-label={`Số đếm ${row.line.ingredient}`} onChange={(event) => setValues((current) => ({ ...current, [row.line.ingredient_id]: event.target.value }))} />
                  <span aria-hidden="true">{row.line.base_unit}</span>
                </span>
                {row.invalid && <small className="sk-diff-minus">Số không hợp lệ</small>}
              </td>
              <td className="ui-num" data-label="Chênh lệch">{row.diff === null
                ? <small>—</small>
                : <span className={row.diff > 0 ? "sk-diff-plus" : row.diff < 0 ? "sk-diff-minus" : "sk-diff-zero"}>{row.diff > 0 ? "+" : ""}{formatQuantity(row.diff)} {row.line.base_unit}</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {visible === 0 && <p className="sk-note sk-count-empty">{onlyOpen && !needle ? "Đã đếm hết các nguyên liệu trong phiếu." : "Không có nguyên liệu nào khớp."}</p>}
        <div className="sk-line-tools is-end">
          <dl className="sk-totals">
            <div><dt>Đã đếm</dt><dd>{counted}/{lines.length} nguyên liệu</dd></div>
            <div><dt>Có chênh lệch</dt><dd>{changed}</dd></div>
            {invalid > 0 && <div><dt className="sk-diff-minus">Ô không hợp lệ</dt><dd className="sk-diff-minus">{invalid}</dd></div>}
            <p className="ui-hint">Chênh lệch tính theo tồn hiện tại; khi xác nhận, hệ thống tính lại theo tồn lúc đó.</p>
          </dl>
        </div>
      </fieldset>

      <div className="ui-form-actions sk-form-foot">
        <ConfirmSubmit name="intent" value="confirm" className="ui-btn ui-btn-primary" message="Xác nhận kiểm kê? Tồn kho của các nguyên liệu đã đếm được đưa về số đếm. Phiếu đã xác nhận không sửa được.">Lưu và xác nhận kiểm kê</ConfirmSubmit>
        <button type="submit" name="intent" value="draft" className="ui-btn">Lưu số đếm</button>
        <p className="ui-hint">Đếm chưa xong thì lưu số đếm, lần sau làm tiếp.</p>
      </div>
    </form>
  );
}
