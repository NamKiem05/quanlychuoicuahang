"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";

export type RefundCall = { code: string; customer: string; phone: string | null; total: string; canOpenRefunds: boolean };

/**
 * Opens once after the store cancels or rejects an order the customer had already paid by transfer: the
 * customer is not told by the website, so the store calls them to say so and to ask for the account the
 * money goes back to. The page checks the order on the server; this only shows what it was given.
 */
export default function RefundCallDialog({ call }: { call: RefundCall }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  // Once closed (button or Esc), a reload of the board does not bring the reminder back.
  const forget = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("refund_call");
    window.history.replaceState(window.history.state, "", url);
  };
  const close = () => { forget(); dialog.current?.close(); };

  return <dialog ref={dialog} className="oo-offer-dialog oo-refund-call" aria-labelledby={titleId} onClose={forget}>
    <header>
      <button type="button" className="oo-refund-call-close" aria-label="Đóng" onClick={close}>×</button>
      <span className="oo-offer-kicker">Khách đã chuyển khoản</span>
      <h2 id={titleId}>Gọi khách để hoàn tiền</h2>
      <p>Đơn {call.code} đã hủy nhưng khách đã trả {call.total}. Hãy gọi báo khách và hỏi số tài khoản nhận lại tiền. Khách cũng có thể tự nhập tài khoản ở trang theo dõi đơn.</p>
    </header>
    <div className="oo-offer-body">
      <dl className="oo-offer-facts">
        <div><dt>Khách</dt><dd><b>{call.customer}</b></dd></div>
        <div><dt>Điện thoại</dt><dd>{call.phone ?? "Không có"}</dd></div>
      </dl>
      {!call.canOpenRefunds && <p className="oo-refund-call-note">Báo chủ cửa hàng để chuyển trả tiền cho khách.</p>}
    </div>
    <footer>
      {call.phone
        ? <a className="oo-offer-accept oo-refund-call-btn" href={`tel:${call.phone}`} onClick={close}>Gọi {call.phone}</a>
        : <button type="button" className="oo-offer-accept" onClick={close}>Đã hiểu</button>}
      {call.canOpenRefunds
        ? <Link className="oo-refund-call-link oo-refund-call-btn" href="/dashboard/refunds">Mở trang Hoàn tiền</Link>
        : <button type="button" className="oo-refund-call-link" onClick={close}>Để sau</button>}
    </footer>
  </dialog>;
}
