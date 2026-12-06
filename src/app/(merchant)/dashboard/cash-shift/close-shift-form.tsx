"use client";

import { useState, type ReactNode } from "react";
import { cashDifference, expectedCash, maxCountedCash, maxSpentCash, parseMoney } from "@/lib/cash-shift";
import { closeCashShift } from "./actions";
import CashCounter, { money, type CashCount } from "./cash-counter";

const differenceText = { match: "Khớp số liệu", over: "Thừa tiền", short: "Thiếu tiền" } as const;
const differenceHint = {
  match: "Tiền trong két bằng số hệ thống.",
  over: "Trong két nhiều hơn số hệ thống. Kiểm tra lại có thu thiếu đơn nào không.",
  short: "Trong két ít hơn số hệ thống. Đếm lại hoặc ghi chú lý do.",
} as const;

/**
 * "Kết ca & đếm tiền": count the drawer (left), check it against the system and hand over (right).
 * Every figure here is a preview: the database computes the expected cash again at closing.
 */
export default function CloseShiftForm({ shiftId, opening, collected, collectedOrders, info }: {
  shiftId: string; opening: number; collected: number; collectedOrders: number; info: ReactNode;
}) {
  const [count, setCount] = useState<CashCount>({ amount: 0, notes: 0 });
  const [spentText, setSpentText] = useState("");
  const [spentNote, setSpentNote] = useState("");
  const [keptText, setKeptText] = useState(opening ? String(opening) : "0");

  const spent = spentText.trim() === "" ? 0 : parseMoney(spentText, maxSpentCash);
  const kept = parseMoney(keptText, maxCountedCash);
  const counted = count.amount;
  const expected = spent === null ? null : expectedCash(opening, collected, spent);
  const difference = counted === null || expected === null ? null : cashDifference(expected, counted);
  const spentTooMuch = spent !== null && spent > opening + collected;
  const keptTooMuch = kept !== null && counted !== null && kept > counted;
  const needsReason = spent !== null && spent > 0 && spentNote.trim() === "";
  const ready = counted !== null && spent !== null && kept !== null && !spentTooMuch && !keptTooMuch && !needsReason;

  return (
    <form action={closeCashShift} className="cs-shift-form" onSubmit={(event) => {
      if (!ready || !difference) { event.preventDefault(); return; }
      const text = difference.kind === "match" ? "khớp" : `${difference.kind === "over" ? "thừa" : "thiếu"} ${money(difference.amount)}`;
      if (!window.confirm(`Chốt ca với ${money(counted!)} trong két (${text}), giữ lại ${money(kept!)} cho ca sau? Ca đã chốt không sửa được.`)) event.preventDefault();
    }}>
      <input type="hidden" name="shift_id" value={shiftId} />
      <div className="cs-col">
        {info}
        <CashCounter name="counted_cash" max={maxCountedCash} title="Tiền mặt trong két" onChange={setCount} />
      </div>

      <div className="cs-col">
        <section className="cs-panel" aria-labelledby="cs-system-title">
          <header className="cs-panel-head"><h2 id="cs-system-title">Số liệu hệ thống</h2></header>
          <div className="cs-fields">
            <label className="cs-field"><span>Tiền đầu ca</span><output className="cs-readonly">{money(opening)}</output></label>
            <label className="cs-field"><span>Tiền mặt đã thu trong ca <small>({collectedOrders} đơn)</small></span><output className="cs-readonly">{money(collected)}</output></label>
            <label className="cs-field">
              <span>Chi tiền mặt trong ca <small>(hoàn tiền, mua vặt)</small></span>
              <input className="cs-amount" name="spent_cash" inputMode="numeric" autoComplete="off" placeholder="0" value={spentText} maxLength={20}
                onChange={(event) => setSpentText(event.target.value)} aria-invalid={spent === null || spentTooMuch || undefined} />
            </label>
            {spent === null && <small className="cs-input-error">Nhập số tiền nguyên, ví dụ 50.000.</small>}
            {spentTooMuch && <small className="cs-input-error">Tiền chi lớn hơn tiền mặt của ca ({money(opening + collected)}).</small>}
            {spent !== null && spent > 0 && <label className="cs-field">
              <span>Lý do chi</span>
              <input name="spent_note" value={spentNote} onChange={(event) => setSpentNote(event.target.value)} maxLength={200} placeholder="Ví dụ: mua đá 30.000₫, trả lại khách 20.000₫" aria-invalid={needsReason || undefined} />
            </label>}
          </div>
        </section>

        <section className="cs-panel" aria-labelledby="cs-check-title">
          <header className="cs-panel-head"><h2 id="cs-check-title">Đối chiếu</h2></header>
          <dl className="cs-rows">
            <div><dt>Cần có trong két</dt><dd>{expected === null ? "—" : money(expected)}</dd></div>
            <div><dt>Đã đếm được</dt><dd>{counted === null ? "—" : money(counted)}</dd></div>
          </dl>
          <p className="cs-gap"><span>Chênh lệch</span><b data-kind={difference?.kind}>{difference ? `${difference.kind === "short" ? "−" : difference.kind === "over" ? "+" : ""}${money(difference.amount)}` : "—"}</b></p>
          {difference && <div className="cs-status" data-kind={difference.kind} role="status"><b>{differenceText[difference.kind]}</b><span>{differenceHint[difference.kind]}</span></div>}
          <label className="cs-field">
            <span>Ghi chú <small>(không bắt buộc)</small></span>
            <textarea name="note" rows={2} maxLength={500} placeholder="Ví dụ: trả nhầm tiền thừa cho khách lúc 19:30" />
          </label>
        </section>

        <section className="cs-panel" aria-labelledby="cs-handover-title">
          <header className="cs-panel-head"><h2 id="cs-handover-title">Bàn giao</h2></header>
          <label className="cs-field">
            <span>Tiền giữ lại cho ca sau</span>
            <input className="cs-amount" name="kept_cash" inputMode="numeric" autoComplete="off" value={keptText} maxLength={20}
              onChange={(event) => setKeptText(event.target.value)} aria-invalid={kept === null || keptTooMuch || undefined} />
          </label>
          {kept === null && <small className="cs-input-error">Nhập số tiền nguyên, ví dụ 500.000.</small>}
          {keptTooMuch && <small className="cs-input-error">Không giữ lại nhiều hơn số tiền đếm được.</small>}
          <dl className="cs-rows is-handover">
            <div><dt>Nộp về quỹ / két sắt</dt><dd>{counted !== null && kept !== null && !keptTooMuch ? money(counted - kept) : "—"}</dd></div>
          </dl>
          <button type="submit" className="cs-button is-close" disabled={!ready}>Chốt ca</button>
        </section>
      </div>
    </form>
  );
}
