"use client";

import { useId, useRef } from "react";
import BankTransferQr from "@/components/retail/bank-transfer-qr";
import { bankShortName, refundTransferNote } from "@/lib/refund-account";
import { recordOrderRefund } from "../actions";
import { PendingSubmit } from "../table-orders/table-orders-live";
import RefundReceiptForm, { RefundReceiptField } from "./refund-receipt-form";

/**
 * "Ghi nhận đã hoàn" of a cancelled transfer order (owner only, 202612260006). GrowDesk moves no money:
 * the owner transfers the money back from the bank app, then records it here, optionally with the
 * bank transaction code and a note, and always with a photo of the transfer (202612270002), which the
 * customer sees too. The database records it once, for the full amount.
 * When the guest gave their account (202612270001), the dialog shows a QR of it with the amount and
 * "HOAN TIEN <code>" filled in, to scan from the bank app.
 */
export type RefundAccount = { holder: string; bankCode: string; number: string | null; last4: string };

export default function RefundRecordDialog({ storeId, orderId, orderCode, amount, amountVnd, customer, phone, account }: {
  storeId: string; orderId: string; orderCode: string; amount: string; amountVnd: number; customer: string; phone: string | null; account: RefundAccount | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return <>
    <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => dialog.current?.showModal()}>Hoàn tiền</button>
    <dialog ref={dialog} className="rf-dialog" aria-labelledby={titleId} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <RefundReceiptForm action={recordOrderRefund} storeId={storeId}>
        <input type="hidden" name="order_id" value={orderId} />
        <input type="hidden" name="return_to" value="refunds" />
        <header>
          <div>
            <h2 id={titleId}>Hoàn tiền cho khách</h2>
            <p>Đơn {orderCode} · {customer}</p>
          </div>
          <button type="button" className="rf-dialog-close" onClick={() => dialog.current?.close()} aria-label="Đóng">×</button>
        </header>
        <div className="rf-dialog-body">
          <p className="rf-dialog-amount"><span>Số tiền hoàn cho khách</span><b>{amount}</b></p>
          {account?.number
            ? <div className="rf-dialog-qr">
              <b>1. Quét mã bằng ứng dụng ngân hàng để chuyển trả</b>
              <BankTransferQr details={{ bank_code: account.bankCode, bank_name: bankShortName(account.bankCode), account_number: account.number,
                account_name: account.holder, amount: amountVnd, reference: refundTransferNote(orderCode) }} />
            </div>
            : <p className="rf-dialog-missing">Khách chưa gửi tài khoản nhận hoàn tiền.{phone ? <> Gọi khách <a href={`tel:${phone}`}>{phone}</a> để hỏi,</> : " Liên hệ khách để hỏi,"} hoặc chờ khách nhập trên trang theo dõi đơn hàng.</p>}
          <p className="rf-dialog-hint">{account?.number ? "2. " : ""}GrowDesk không tự chuyển tiền. Sau khi chuyển xong, chụp màn hình giao dịch và ghi nhận ở đây. Đã ghi nhận thì không sửa được, và số tài khoản của khách chỉ còn 4 số cuối.</p>
          <RefundReceiptField />
          <label className="ui-field"><span>Mã giao dịch ngân hàng <small>(không bắt buộc)</small></span>
            <input className="ui-input" name="refund_reference" maxLength={60} autoComplete="off" placeholder="Ví dụ: FT24360123456" /></label>
          <label className="ui-field"><span>Ghi chú <small>(không bắt buộc)</small></span>
            <textarea className="ui-textarea" name="refund_note" maxLength={250} rows={3} placeholder="Ví dụ: đã chuyển lại qua Vietcombank lúc 14:30" /></label>
        </div>
        <footer>
          <button type="button" className="ui-btn" onClick={() => dialog.current?.close()}>Hủy</button>
          <PendingSubmit className="ui-btn ui-btn-primary">Ghi nhận đã hoàn {amount}</PendingSubmit>
        </footer>
      </RefundReceiptForm>
    </dialog>
  </>;
}
