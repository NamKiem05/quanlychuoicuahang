"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import RefundReceiptForm from "../../refunds/refund-receipt-form";

/** Closes the dialog when the action has answered, so its message (a toast) is not hidden behind it. */
function CloseWhenDone({ close }: { close: () => void }) {
  const { pending } = useFormStatus();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current && !pending) close();
    sent.current = pending;
  }, [pending, close]);
  return null;
}

/** "Ghi nhận hoàn tiền": the refund form in a dialog. The fields come from the page. */
export default function RefundDialog({ action, storeId, children }: { action: (form: FormData) => Promise<void>; storeId: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useCallback(() => dialog.current?.close(), []);
  return (
    <>
      <button type="button" className="fi-button" onClick={() => dialog.current?.showModal()}>Ghi nhận hoàn tiền</button>
      <dialog ref={dialog} className="fi-dialog" aria-labelledby="fi-refund-dialog-title" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <header>
          <div>
            <h2 id="fi-refund-dialog-title">Ghi nhận hoàn tiền</h2>
            <p>Đây là ghi sổ, GrowDesk không chuyển tiền. Doanh thu bị trừ vào hôm nay; giá vốn giữ nguyên vì món đã làm.</p>
          </div>
          <button type="button" className="fi-dialog-close" onClick={close} aria-label="Đóng">×</button>
        </header>
        <RefundReceiptForm action={action} storeId={storeId} className="fi-form is-dialog">
          <CloseWhenDone close={close} />
          {children}
        </RefundReceiptForm>
      </dialog>
    </>
  );
}
