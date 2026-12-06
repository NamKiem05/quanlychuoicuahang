"use client";

import { useState, type ReactNode } from "react";
import { cashDifference, maxOpeningCash } from "@/lib/cash-shift";
import { openCashShift } from "./actions";
import CashCounter, { money, type CashCount } from "./cash-counter";

/**
 * "Mở ca & đếm tiền": count the float in the drawer (left); on the right, the cash the last shift left
 * (when known) to check the count against it, and the button that opens the shift.
 */
export default function OpenShiftForm({ previousKept, info }: { previousKept: number | null; info: ReactNode }) {
  const [count, setCount] = useState<CashCount>({ amount: 0, notes: 0 });
  const difference = previousKept === null || count.amount === null ? null : cashDifference(previousKept, count.amount);
  return (
    <form action={openCashShift} className="cs-shift-form">
      <div className="cs-col">
        {info}
        <CashCounter name="opening_cash" max={maxOpeningCash} title="Tiền lẻ đầu ca trong két" onChange={setCount} />
      </div>
      <div className="cs-col">
        <section className="cs-panel" aria-labelledby="cs-open-title">
          <header className="cs-panel-head"><h2 id="cs-open-title">Mở ca</h2></header>
          <dl className="cs-rows">
            {previousKept !== null && <div><dt>Ca trước để lại</dt><dd>{money(previousKept)}</dd></div>}
            <div><dt>Đã đếm được</dt><dd>{count.amount === null ? "—" : money(count.amount)}</dd></div>
          </dl>
          {difference && <div className="cs-status" data-kind={difference.kind} role="status">
            <b>{difference.kind === "match" ? "Khớp với ca trước" : `${difference.kind === "over" ? "Nhiều hơn" : "Ít hơn"} ca trước ${money(difference.amount)}`}</b>
            <span>{difference.kind === "match" ? "Két đúng như lúc ca trước bàn giao." : "Báo chủ quán nếu không rõ lý do."}</span>
          </div>}
          <button type="submit" className="cs-button" disabled={count.amount === null}>Mở ca{count.amount ? ` với ${money(count.amount)}` : ""}</button>
          <p className="cs-hint">Két trống thì để 0₫. Sau khi mở ca, tiền mặt bạn thu được tự cộng vào ca.</p>
        </section>
      </div>
    </form>
  );
}
