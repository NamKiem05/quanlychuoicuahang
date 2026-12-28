"use client";

import { useRef, useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import DialogHead, { closeOnBackdrop } from "@/components/ui/dialog-head";
import { cashDifference, expectedCash, maxCountedCash, maxSpentCash, parseMoney } from "@/lib/cash-shift";
import { money } from "../cash-shift/cash-counter";
import DifferenceBadge from "../cash-shift/difference-badge";
import { ownerCloseShift, receiveShiftCash } from "./actions";

export type Filters = { from: string; to: string; staff: string; only: string };

/** The history filters, sent with each action so the page comes back as the owner left it. */
function FilterFields({ filters }: { filters: Filters }) {
  return <>{Object.entries(filters).map(([key, value]) => value ? <input key={key} type="hidden" name={`filter_${key}`} value={value} /> : null)}</>;
}

/**
 * "Chốt hộ": the owner counts the drawer of a member who left without closing, enters any cash spent,
 * and gives the reason. Figures are a preview; the database computes the expected cash again.
 */
export function OwnerCloseDialog({ shiftId, name, opening, collected, filters }: {
  shiftId: string; name: string; opening: number; collected: number; filters: Filters;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [countedText, setCountedText] = useState("");
  const [spentText, setSpentText] = useState("");
  const [spentNote, setSpentNote] = useState("");
  const [note, setNote] = useState("");
  const counted = countedText.trim() === "" ? null : parseMoney(countedText, maxCountedCash);
  const spent = spentText.trim() === "" ? 0 : parseMoney(spentText, maxSpentCash);
  const expected = spent === null ? null : expectedCash(opening, collected, spent);
  const difference = counted === null || expected === null ? null : cashDifference(expected, counted);
  const spentTooMuch = spent !== null && spent > opening + collected;
  const ready = counted !== null && spent !== null && !spentTooMuch && note.trim() !== "" && (spent === 0 || spentNote.trim() !== "");

  return <>
    <button type="button" className="ui-btn ui-btn-sm" onClick={() => dialog.current?.showModal()}>Chốt hộ</button>
    <dialog ref={dialog} className="ui-dialog cs-dialog" aria-labelledby={`sm-close-${shiftId}`} onMouseDown={closeOnBackdrop}>
      <DialogHead id={`sm-close-${shiftId}`} title={`Chốt hộ ca của ${name}`} onClose={() => dialog.current?.close()}
        note="Dùng khi nhân viên về mà quên chốt ca. Bạn đếm tiền của ca và ghi lý do; tiền này tính là bạn đã nhận." />
      <form action={ownerCloseShift} onSubmit={(event) => { if (!ready) event.preventDefault(); }}>
        <input type="hidden" name="shift_id" value={shiftId} />
        <FilterFields filters={filters} />
        <div className="ui-dialog-body cs-dialog-body">
        <label className="ui-field">
          <span>Tiền mặt đếm được <small>· cần có {expected === null ? "—" : money(expected)}</small></span>
          <input className="ui-input cs-amount" name="counted_cash" inputMode="numeric" autoComplete="off" placeholder="0" value={countedText} maxLength={20}
            onChange={(event) => setCountedText(event.target.value)} aria-invalid={(countedText.trim() !== "" && counted === null) || undefined} />
        </label>
        {difference && <div><DifferenceBadge kind={difference.kind}>
          {difference.kind === "match" ? "Khớp" : `${difference.kind === "over" ? "Thừa" : "Thiếu"} ${money(difference.amount)}`}</DifferenceBadge></div>}
        <label className="ui-field">
          <span>Chi tiền mặt trong ca <small>(nếu có)</small></span>
          <input className="ui-input cs-amount" name="spent_cash" inputMode="numeric" autoComplete="off" placeholder="0" value={spentText} maxLength={20}
            onChange={(event) => setSpentText(event.target.value)} aria-invalid={spent === null || spentTooMuch || undefined} />
        </label>
        {spentTooMuch && <small className="ui-error">Tiền chi lớn hơn tiền mặt của ca ({money(opening + collected)}).</small>}
        {spent !== null && spent > 0 && <label className="ui-field">
          <span>Lý do chi</span>
          <input className="ui-input" name="spent_note" value={spentNote} maxLength={200} onChange={(event) => setSpentNote(event.target.value)} />
        </label>}
        <label className="ui-field">
          <span>Lý do chốt hộ <small>(bắt buộc)</small></span>
          <textarea className="ui-textarea" name="note" rows={2} maxLength={200} value={note} required onChange={(event) => setNote(event.target.value)}
            placeholder="Ví dụ: Lan về lúc 22:00 quên chốt ca, tiền để trong két." />
        </label>
        </div>
        <div className="ui-dialog-actions">
          <button type="button" className="ui-btn" onClick={() => dialog.current?.close()}>Hủy</button>
          <ConfirmSubmit className="ui-btn ui-btn-primary" disabled={!ready} confirmLabel="Chốt ca" pendingLabel="Đang chốt ca…"
            message={`Chốt ca của ${name} với ${money(counted ?? 0)} đếm được? Ca đã chốt không sửa được.`}>Chốt ca{counted !== null ? ` với ${money(counted)}` : ""}</ConfirmSubmit>
        </div>
      </form>
    </dialog>
  </>;
}

/** "Đã nhận X₫": the owner confirms receiving the cash a closed shift handed over. */
export function ReceiveButton({ shiftId, name, amount, filters }: { shiftId: string; name: string; amount: number; filters: Filters }) {
  return <form action={receiveShiftCash}>
    <input type="hidden" name="shift_id" value={shiftId} />
    <FilterFields filters={filters} />
    <ConfirmSubmit className="ui-btn ui-btn-primary ui-btn-sm" confirmLabel="Đã nhận tiền" message={`Bạn đã nhận ${money(amount)} từ ${name}? Ca này sẽ được ghi là đã nộp tiền.`}>Đã nhận {money(amount)}</ConfirmSubmit>
  </form>;
}
