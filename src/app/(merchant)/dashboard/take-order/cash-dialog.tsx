"use client";

import { useEffect, useRef, useState } from "react";
import DialogHead from "@/components/ui/dialog-head";
import { money } from "@/components/order-menu/order-menu";
import { cashSuggestions, readCash } from "@/lib/cash-change";

/** Cash at the counter: what the guest hands over and the change to give back. Rendered only while open. */
export default function CashDialog({ label, due, busy, sendsFirst, onConfirm, onClose }: {
  label: string; due: number; busy: boolean;
  /** The dishes still in the cart go to the kitchen together with the payment. */
  sendsFirst: boolean;
  onConfirm: (received: number) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const received = readCash(text);
  const short = received !== null && received < due;
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  return (
    <dialog ref={dialog} className="ui-dialog take-cash" aria-labelledby="take-cash-title"
      onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); if (!busy && !short) onConfirm(received ?? due); }}>
        <DialogHead id="take-cash-title" title={<>Thu tiền mặt, {label}</>}
          note={sendsFirst ? "Món trong giỏ được gửi bếp khi bạn bấm Đã thu tiền." : undefined} onClose={busy ? undefined : () => dialog.current?.close()} />
        <div className="ui-dialog-body">
          <p className="take-cash-due"><span>Khách cần trả</span><b>{money(due)}</b></p>
          <label className="ui-field">Khách đưa
            <input className="ui-input" inputMode="numeric" autoComplete="off" value={received === null ? "" : received.toLocaleString("vi-VN")}
              onChange={(event) => setText(event.target.value)} placeholder={due.toLocaleString("vi-VN")} aria-invalid={short || undefined} />
          </label>
          <div className="take-cash-notes" role="group" aria-label="Chọn nhanh số tiền khách đưa">
            {cashSuggestions(due).map((value) => <button type="button" className="ui-btn ui-btn-sm" key={value} aria-pressed={(received ?? due) === value}
              onClick={() => setText(String(value))}>{value === due ? "Đưa đủ" : money(value)}</button>)}
          </div>
          <p className="take-cash-change" role="status" data-short={short || undefined}>
            <span>{short ? "Còn thiếu" : "Tiền thối lại"}</span><b>{money(Math.abs((received ?? due) - due))}</b></p>
        </div>
        <footer className="ui-dialog-actions">
          <button type="button" className="ui-btn" disabled={busy} onClick={() => dialog.current?.close()}>Quay lại</button>
          <button type="submit" className="ui-btn ui-btn-primary" disabled={busy || short} aria-busy={busy}>{busy ? "Đang xử lý…" : "Đã thu tiền"}</button>
        </footer>
      </form>
    </dialog>
  );
}
