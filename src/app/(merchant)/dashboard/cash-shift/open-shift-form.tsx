"use client";

import { useState } from "react";
import { maxOpeningCash, parseMoney } from "@/lib/cash-shift";
import { openCashShift } from "./actions";
import { money } from "./cash-counter";

/**
 * "Bắt đầu ca": the cash the member starts with. Every shift hands all its cash to the owner at closing,
 * so a shift normally starts with 0; enter an amount only for change received from the owner.
 */
export default function OpenShiftForm({ next }: { next?: string }) {
  const [text, setText] = useState("0");
  const amount = parseMoney(text, maxOpeningCash);
  return (
    <form action={openCashShift}>
      {next && <input type="hidden" name="next" value={next} />}
      <div className="ui-dialog-body cs-dialog-body">
      <label className="ui-field">
        <span>Tiền đầu ca</span>
        <input className="ui-input cs-amount" name="opening_cash" inputMode="numeric" autoComplete="off" value={text} maxLength={20} autoFocus
          onFocus={(event) => event.target.select()} onChange={(event) => setText(event.target.value)} aria-invalid={amount === null || undefined}
          aria-describedby="cs-open-hint" />
      </label>
      <p id="cs-open-hint" className={amount === null ? "ui-error" : "ui-hint"}>
        {amount === null ? "Nhập số tiền nguyên, ví dụ 200.000." : "Mặc định 0₫ vì ca trước đã nộp hết tiền cho chủ quán. Chỉ nhập nếu bạn nhận tiền lẻ để thối cho khách."}
      </p>
      </div>
      <div className="ui-dialog-actions"><button type="submit" className="ui-btn ui-btn-primary" disabled={amount === null}>Bắt đầu ca{amount ? ` với ${money(amount)}` : ""}</button></div>
    </form>
  );
}
