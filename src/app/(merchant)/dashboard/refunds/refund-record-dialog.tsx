"use client";

import { useId, useRef } from "react";
import { recordOrderRefund } from "../actions";
import { PendingSubmit } from "../table-orders/table-orders-live";

/**
 * "Ghi nhận đã hoàn" of a cancelled transfer order (owner only, 202612260006). GrowDesk moves no money:
 * the owner transfers the money back from the bank app, then records it here, optionally with the
 * bank transaction code and a note. The database records it once, for the full amount.
 */
export default function RefundRecordDialog({ orderId, orderCode, amount, customer }: {
  orderId: string; orderCode: string; amount: string; customer: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return <>
    <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => dialog.current?.showModal()}>Ghi nhận đã hoàn</button>
    <dialog ref={dialog} className="rf-dialog" aria-labelledby={titleId} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <form action={recordOrderRefund}>
        <input type="hidden" name="order_id" value={orderId} />
        <input type="hidden" name="return_to" value="refunds" />
        <header>
          <div>
            <h2 id={titleId}>Ghi nhận hoàn tiền</h2>
            <p>Đơn {orderCode} · {customer}</p>
          </div>
          <button type="button" className="rf-dialog-close" onClick={() => dialog.current?.close()} aria-label="Đóng">×</button>
        </header>
        <div className="rf-dialog-body">
          <p className="rf-dialog-amount"><span>Số tiền hoàn cho khách</span><b>{amount}</b></p>
          <p className="rf-dialog-hint">GrowDesk không tự chuyển tiền. Bạn chuyển trả khách trong ứng dụng ngân hàng trước, rồi ghi nhận ở đây. Đã ghi nhận thì không sửa được.</p>
          <label className="ui-field"><span>Mã giao dịch ngân hàng <small>(không bắt buộc)</small></span>
            <input className="ui-input" name="refund_reference" maxLength={60} autoComplete="off" placeholder="Ví dụ: FT24360123456" /></label>
          <label className="ui-field"><span>Ghi chú <small>(không bắt buộc)</small></span>
            <textarea className="ui-textarea" name="refund_note" maxLength={250} rows={3} placeholder="Ví dụ: đã chuyển lại qua Vietcombank lúc 14:30" /></label>
        </div>
        <footer>
          <button type="button" className="ui-btn" onClick={() => dialog.current?.close()}>Hủy</button>
          <PendingSubmit className="ui-btn ui-btn-primary">Ghi nhận đã hoàn {amount}</PendingSubmit>
        </footer>
      </form>
    </dialog>
  </>;
}
