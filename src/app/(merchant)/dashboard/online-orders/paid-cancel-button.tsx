"use client";

import { useId, useRef, useState } from "react";
import { PendingSubmit } from "../table-orders/table-orders-live";

/** The customer of an order already paid by transfer: they are called before the store cancels it. */
export type PaidCustomer = { customer: string; phone: string | null; total: string };

type Props = {
  code: string;
  paid: PaidCustomer;
  /** The button on the card or in the detail dialog, also the final button ("Từ chối", "Hủy đơn"). */
  label: string;
  /** "từ chối" or "hủy", in the sentences of the dialog. */
  verb: string;
  className?: string;
  /** Sent with the final button, as a status button does (name="status" value="rejected"). */
  name?: string;
  value?: string;
};

/**
 * Cancels or rejects an order the customer already paid by transfer, in two steps (2026-12-27): first a
 * reminder to call the customer, to tell them and ask for the account the money goes back to; then
 * "Bạn có muốn … ?", whose button submits the surrounding form. Nothing is sent before that last step,
 * and the server action checks everything again. Must sit inside the form it submits.
 */
export default function PaidCancelButton({ code, paid, label, verb, className, name, value }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [step, setStep] = useState<"call" | "confirm">("call");

  function open() {
    // Required fields of the form (the reason of an unfulfilled order) are checked before the dialog opens.
    const form = opener.current?.form;
    if (form && !form.reportValidity()) return;
    setStep("call");
    dialog.current?.showModal();
  }
  const close = () => dialog.current?.close();

  return <>
    <button ref={opener} type="button" className={className} onClick={open}>{label}</button>
    <dialog ref={dialog} className="oo-offer-dialog oo-paid-cancel" aria-labelledby={titleId}>
      <header>
        <button type="button" className="oo-paid-cancel-close" aria-label="Đóng" onClick={close}>×</button>
        <span className="oo-offer-kicker">Khách đã chuyển khoản {paid.total}</span>
        {step === "call" ? <>
          <h2 id={titleId}>Gọi khách trước khi {verb}</h2>
          <p>Báo khách đơn {code} sẽ bị {verb} và hỏi số tài khoản nhận lại tiền. Khách cũng có thể tự nhập tài khoản ở trang theo dõi đơn.</p>
        </> : <>
          <h2 id={titleId}>Bạn có muốn {verb} đơn {code}?</h2>
          <p>Sau khi {verb}, đơn nằm ở trang Hoàn tiền để chuyển trả {paid.total} cho khách.</p>
        </>}
      </header>
      {step === "call" && <div className="oo-offer-body">
        <dl className="oo-offer-facts">
          <div><dt>Khách</dt><dd><b>{paid.customer}</b></dd></div>
          <div><dt>Điện thoại</dt><dd>{paid.phone ?? "Không có"}</dd></div>
        </dl>
      </div>}
      <footer>
        {step === "call" ? <>
          {paid.phone
            ? <a className="oo-offer-accept oo-paid-cancel-btn" href={`tel:${paid.phone}`} onClick={() => setStep("confirm")}>Gọi {paid.phone}</a>
            : <span />}
          <button type="button" className="oo-paid-cancel-next" onClick={() => setStep("confirm")}>{paid.phone ? "Đã gọi, tiếp tục" : "Tiếp tục"}</button>
        </> : <>
          <button type="button" className="oo-paid-cancel-next" onClick={close}>Không</button>
          <PendingSubmit className="oo-offer-decline" name={name} value={value} pendingLabel="Đang xử lý…">{label}</PendingSubmit>
        </>}
      </footer>
    </dialog>
  </>;
}
