"use client";

import { useState } from "react";
import { banknoteTotal, banknotes, maxNotesPerValue, parseNoteCount } from "@/lib/cash-shift";

export const money = (amount: number) => `${amount.toLocaleString("vi-VN")}₫`;

/** What the counter holds: the total (null when a count is invalid or above the limit) and the number of notes. */
export type CashCount = { amount: number | null; notes: number };

/**
 * Grid of Vietnamese banknotes (a drawn note, its value, the number of notes). Submits the total only,
 * in `name`; the database stores and checks the amount. Remount it (key) to clear the count.
 */
export default function CashCounter({ name, max, onChange }: { name: string; max: number; onChange?: (count: CashCount) => void }) {
  const [counts, setCounts] = useState<Record<number, string>>({});
  const total = banknoteTotal(counts);
  const amount = total !== null && total <= max ? total : null;

  const step = (value: number, delta: number) => {
    const current = parseNoteCount(counts[value] ?? "") ?? 0;
    const next = Math.min(maxNotesPerValue, Math.max(0, current + delta));
    update({ ...counts, [value]: next ? String(next) : "" });
  };

  function update(next: Record<number, string>) {
    setCounts(next);
    const nextTotal = banknoteTotal(next);
    onChange?.({
      amount: nextTotal !== null && nextTotal <= max ? nextTotal : null,
      notes: banknotes.reduce((sum, value) => sum + (parseNoteCount(next[value] ?? "") ?? 0), 0),
    });
  }

  return <>
    <ul className="cs-bills">
      {banknotes.map((value) => {
        const count = parseNoteCount(counts[value] ?? "");
        const label = `${value.toLocaleString("vi-VN")}₫`;
        return <li key={value} className="cs-bill" data-value={value} data-filled={count ? "" : undefined}>
          <span className="cs-bill-art" aria-hidden="true"><i /><b>{(value / 1000).toLocaleString("vi-VN")}</b></span>
          <span className="cs-bill-label">{label}</span>
          <span className="cs-bill-qty">
            <button type="button" onClick={() => step(value, -1)} disabled={!count} aria-label={`Bớt một tờ ${label}`}>−</button>
            <input inputMode="numeric" autoComplete="off" placeholder="0" value={counts[value] ?? ""} maxLength={6}
              aria-label={`Số tờ ${label}`} aria-invalid={count === null || undefined}
              onFocus={(event) => event.target.select()}
              onKeyDown={(event) => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                step(value, event.key === "ArrowUp" ? 1 : -1);
              }}
              onChange={(event) => update({ ...counts, [value]: event.target.value })} />
            <button type="button" onClick={() => step(value, 1)} aria-label={`Thêm một tờ ${label}`}>+</button>
          </span>
          <span className="cs-bill-unit">tờ</span>
        </li>;
      })}
    </ul>
    {total === null && <small className="cs-input-error">Số tờ phải là số nguyên từ 0.</small>}
    {total !== null && total > max && <small className="cs-input-error">Tổng vượt giới hạn {money(max)}.</small>}
    <input type="hidden" name={name} value={amount === null ? "" : String(amount)} />
  </>;
}
