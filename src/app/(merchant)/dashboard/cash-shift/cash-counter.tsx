"use client";

import { useState } from "react";
import { banknoteTotal, banknotes, maxNotesPerValue, parseMoney, parseNoteCount } from "@/lib/cash-shift";

export const money = (amount: number) => `${amount.toLocaleString("vi-VN")}₫`;

/** What the counter holds: the total (null when invalid) and how many notes were counted. */
export type CashCount = { amount: number | null; notes: number };

/**
 * "Tiền mặt trong két": a row per Vietnamese banknote (number of notes and its value), with the total
 * at the bottom, or one total typed directly. Submits the total only, in `name`; the database stores
 * and checks the amount.
 */
export default function CashCounter({ name, max, title, onChange }: { name: string; max: number; title: string; onChange?: (count: CashCount) => void }) {
  const [mode, setMode] = useState<"notes" | "total">("notes");
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [typed, setTyped] = useState("");
  const counted = banknoteTotal(counts);
  const noteCount = (source: Record<number, string>) => banknotes.reduce((sum, value) => sum + (parseNoteCount(source[value] ?? "") ?? 0), 0);
  const amount = mode === "notes" ? (counted !== null && counted <= max ? counted : null) : parseMoney(typed, max);

  function update(next: { counts?: Record<number, string>; typed?: string; mode?: "notes" | "total" }) {
    const nextMode = next.mode ?? mode;
    const nextCounts = next.counts ?? counts;
    const nextTyped = next.typed ?? typed;
    if (next.counts) setCounts(nextCounts);
    if (next.typed !== undefined) setTyped(nextTyped);
    if (next.mode) setMode(nextMode);
    const total = banknoteTotal(nextCounts);
    onChange?.(nextMode === "notes"
      ? { amount: total !== null && total <= max ? total : null, notes: noteCount(nextCounts) }
      : { amount: parseMoney(nextTyped, max), notes: 0 });
  }
  const step = (value: number, delta: number) => {
    const current = parseNoteCount(counts[value] ?? "") ?? 0;
    const next = Math.min(maxNotesPerValue, Math.max(0, current + delta));
    update({ counts: { ...counts, [value]: next ? String(next) : "" } });
  };

  return (
    <section className="cs-panel cs-counter" aria-labelledby={`${name}-title`}>
      <header className="cs-panel-head">
        <h2 id={`${name}-title`}>{title}</h2>
        <div className="cs-counter-modes" role="group" aria-label="Cách nhập tiền">
          <button type="button" aria-pressed={mode === "notes"} onClick={() => update({ mode: "notes" })}>Đếm theo tờ</button>
          <button type="button" aria-pressed={mode === "total"} onClick={() => update({ mode: "total" })}>Nhập tổng</button>
        </div>
      </header>
      {mode === "notes" ? <table className="cs-notes">
        <thead><tr><th scope="col">Mệnh giá</th><th scope="col" className="is-qty">Số tờ</th><th scope="col" className="is-num">Thành tiền</th></tr></thead>
        <tbody>
          {banknotes.map((value) => {
            const count = parseNoteCount(counts[value] ?? "");
            const label = value.toLocaleString("vi-VN");
            return <tr key={value} data-filled={count ? "" : undefined} data-invalid={count === null || undefined}>
              <th scope="row"><span className="cs-swatch" data-value={value} aria-hidden="true" />{label}</th>
              <td className="is-qty">
                <span className="cs-stepper">
                  <button type="button" onClick={() => step(value, -1)} aria-label={`Bớt một tờ ${label}`} disabled={!count}>−</button>
                  <input inputMode="numeric" autoComplete="off" placeholder="0" value={counts[value] ?? ""} maxLength={6}
                    aria-label={`Số tờ ${label}`} aria-invalid={count === null || undefined}
                    onFocus={(event) => event.target.select()}
                    onChange={(event) => update({ counts: { ...counts, [value]: event.target.value } })} />
                  <button type="button" onClick={() => step(value, 1)} aria-label={`Thêm một tờ ${label}`}>+</button>
                </span>
              </td>
              <td className="is-num cs-line-sum">{count === null ? "—" : money(value * count)}</td>
            </tr>;
          })}
        </tbody>
        <tfoot><tr>
          <th scope="row">Tổng</th>
          <td className="is-qty">{noteCount(counts)} tờ</td>
          <td className="is-num">{counted === null ? "—" : money(counted)}</td>
        </tr></tfoot>
      </table> : <label className="cs-money-input is-large">
        <input inputMode="numeric" autoComplete="off" placeholder="Ví dụ 1.250.000" value={typed} maxLength={20}
          aria-label={title} aria-invalid={(typed.trim() !== "" && amount === null) || undefined} onChange={(event) => update({ typed: event.target.value })} />
        <b>₫</b>
      </label>}
      {mode === "total" && typed.trim() !== "" && amount === null && <small className="cs-input-error">Nhập số tiền nguyên, ví dụ 1.250.000.</small>}
      {mode === "notes" && counted === null && <small className="cs-input-error">Số tờ phải là số nguyên từ 0.</small>}
      {mode === "notes" && counted !== null && counted > max && <small className="cs-input-error">Tổng vượt giới hạn {money(max)}.</small>}
      <input type="hidden" name={name} value={amount === null ? "" : String(amount)} />
    </section>
  );
}
