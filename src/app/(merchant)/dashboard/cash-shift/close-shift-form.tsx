"use client";

import { useState } from "react";
import { cashDifference, expectedCash, maxCountedCash, maxSpentCash, parseMoney } from "@/lib/cash-shift";
import { closeCashShift } from "./actions";
import CashCounter, { money, type CashCount } from "./cash-counter";
import { CounterIcon } from "./icons";

/**
 * "Đếm tiền thực tế" of the open shift: count the drawer, enter cash spent, then confirm; all the cash
 * counted goes to the owner. Every figure is a preview: the database computes the expected cash again.
 */
export default function CloseShiftForm({ shiftId, opening, collected }: { shiftId: string; opening: number; collected: number }) {
  const [resetKey, setResetKey] = useState(0);
  const [count, setCount] = useState<CashCount>({ amount: 0, notes: 0 });
  const [spentText, setSpentText] = useState("");
  const [spentNote, setSpentNote] = useState("");
  const [note, setNote] = useState("");

  const spent = spentText.trim() === "" ? 0 : parseMoney(spentText, maxSpentCash);
  const counted = count.amount;
  const expected = spent === null ? null : expectedCash(opening, collected, spent);
  const difference = counted === null || expected === null ? null : cashDifference(expected, counted);
  const spentTooMuch = spent !== null && spent > opening + collected;
  const needsReason = spent !== null && spent > 0 && spentNote.trim() === "";
  // A count that does not match must be explained before closing.
  const mismatch = difference !== null && difference.kind !== "match";
  const needsGapReason = mismatch && note.trim() === "";
  const ready = counted !== null && spent !== null && !spentTooMuch && !needsReason && !needsGapReason;
  const signed = difference ? `${difference.kind === "short" ? "−" : difference.kind === "over" ? "+" : ""}${money(difference.amount)}` : "—";

  function reset() {
    setResetKey((key) => key + 1);
    setCount({ amount: 0, notes: 0 });
    setSpentText(""); setSpentNote(""); setNote("");
  }

  return (
    <form action={closeCashShift} className="cs-count-card" onSubmit={(event) => {
      if (!ready || !difference) { event.preventDefault(); return; }
      const text = difference.kind === "match" ? "khớp" : `${difference.kind === "over" ? "thừa" : "thiếu"} ${money(difference.amount)}`;
      if (!window.confirm(`Chốt ca với ${money(counted!)} trong két (${text}) và nộp toàn bộ ${money(counted!)} cho chủ quán? Ca đã chốt không sửa được.`)) event.preventDefault();
    }}>
      <input type="hidden" name="shift_id" value={shiftId} />
      <header className="cs-count-head">
        <span className="cs-count-icon" aria-hidden="true"><CounterIcon /></span>
        <div><h2>Đếm tiền thực tế</h2><p>Đếm số tiền mặt trong két và nhập số tờ từng loại.</p></div>
      </header>

      <CashCounter key={resetKey} name="counted_cash" max={maxCountedCash} onChange={setCount} />

      <div className="cs-tally">
        <div><span className="cs-tally-icon is-coins" aria-hidden="true">₫</span><p><small>Tổng tiền mặt đếm được</small><b>{counted === null ? "—" : money(counted)}</b><small>{count.notes} tờ</small></p></div>
        <div data-kind={difference?.kind}><span className="cs-tally-icon is-scale" aria-hidden="true">⚖</span><p><small>Chênh lệch</small><b>{signed}</b>
          <small>{difference ? difference.kind === "match" ? "Khớp số liệu" : `(${difference.kind === "over" ? "Thừa" : "Thiếu"} ${money(difference.amount)})` : ""} · cần có {expected === null ? "—" : money(expected)}</small></p></div>
      </div>

      <div className="cs-extra">
        <label className="cs-field">
          <span>Chi tiền mặt trong ca <small>(hoàn tiền, mua vặt)</small></span>
          <input className="cs-amount" name="spent_cash" inputMode="numeric" autoComplete="off" placeholder="0" value={spentText} maxLength={20}
            onChange={(event) => setSpentText(event.target.value)} aria-invalid={spent === null || spentTooMuch || undefined} />
        </label>
        {/* Every shift hands all its cash to the owner: nothing is kept for the next shift. */}
        <div className="cs-field cs-handover">
          <span>Nộp lại cho chủ quán</span>
          <output aria-live="polite">{counted === null ? "—" : money(counted)}</output>
        </div>
        {spent !== null && spent > 0 && <label className="cs-field is-wide">
          <span>Lý do chi</span>
          <input name="spent_note" value={spentNote} onChange={(event) => setSpentNote(event.target.value)} maxLength={200} placeholder="Ví dụ: mua đá 30.000₫, trả lại khách 20.000₫" aria-invalid={needsReason || undefined} />
        </label>}
      </div>
      {spent === null && <small className="cs-input-error">Tiền chi: nhập số tiền nguyên, ví dụ 50.000.</small>}
      {spentTooMuch && <small className="cs-input-error">Tiền chi lớn hơn tiền mặt của ca ({money(opening + collected)}).</small>}

      <label className="cs-field cs-note-field" data-required={mismatch || undefined}>
        <span>{mismatch ? <>Lý do chênh lệch <em>(bắt buộc vì {difference!.kind === "short" ? "thiếu" : "thừa"} {money(difference!.amount)})</em></> : "Ghi chú (nếu có)"}</span>
        <textarea name="note" rows={2} maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} aria-invalid={needsGapReason || undefined} required={mismatch}
          placeholder={mismatch ? "Ví dụ: trả nhầm tiền thừa cho khách bàn 4 lúc 19:30; đơn MO-… khách chưa trả…" : "Ghi chú thêm về ca (nếu có)…"} />
        <span className="cs-note-foot">{needsGapReason ? <small className="cs-note-warn">Nhập lý do trước khi chốt ca.</small> : <span />}<small className="cs-counter-chars">{note.length}/200</small></span>
      </label>

      <div className="cs-actions">
        <button type="button" className="cs-button is-ghost" onClick={reset}><span aria-hidden="true">↺</span> Đặt lại</button>
        <button type="submit" className="cs-button" disabled={!ready}><span aria-hidden="true">✓</span> Xác nhận &amp; chốt ca</button>
      </div>
    </form>
  );
}
