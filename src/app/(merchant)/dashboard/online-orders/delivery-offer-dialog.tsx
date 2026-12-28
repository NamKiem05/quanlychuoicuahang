"use client";

import { useEffect, useId, useRef } from "react";
import DialogHead from "@/components/ui/dialog-head";
import { respondDelivery } from "../actions";
import { PendingSubmit } from "../table-orders/table-orders-live";

export type DeliveryOffer = {
  id: string; code: string; customer: string; phone: string | null; address: string | null;
  items: { id: string; name: string; quantity: number; options: string[] }[];
  total: string; payment: string; note: string | null; waiting: number;
};

/**
 * A delivery the owner or a manager chose this member for (migration 202612260004). It opens by itself
 * and can only be answered: "Hủy" gives the order back to be given to someone else, "Nhận đơn" keeps it.
 * There is no close button, and Esc or a click outside does nothing. One offer at a time (the page keys
 * this on the order, so the next offer opens once the answer is saved).
 */
export default function DeliveryOfferDialog({ offer }: { offer: DeliveryOffer }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return <dialog ref={dialog} className="ui-dialog oo-offer-dialog" aria-labelledby={titleId} onCancel={(event) => event.preventDefault()}>
    <DialogHead id={titleId} title={<>Bạn được giao đơn {offer.code}</>}
      note={<>Nhận đơn này để đi giao, hoặc hủy để chủ cửa hàng chọn người khác.{offer.waiting > 1 && <> Còn {offer.waiting - 1} đơn khác chờ bạn trả lời.</>}</>} />
    <div className="oo-offer-body">
      <dl className="oo-offer-facts">
        <div><dt>Khách</dt><dd><b>{offer.customer}</b>{offer.phone && <> · <a href={`tel:${offer.phone}`}>{offer.phone}</a></>}</dd></div>
        {offer.address && <div><dt>Giao tới</dt><dd>{offer.address}</dd></div>}
        <div><dt>Thanh toán</dt><dd>{offer.payment}</dd></div>
        {offer.note && <div><dt>Ghi chú</dt><dd>{offer.note}</dd></div>}
      </dl>
      {offer.items.length > 0 && <ul className="oo-offer-items">{offer.items.map((item) => <li key={item.id}>
        <span>{item.name}{item.options.length > 0 && <small>{item.options.join(" · ")}</small>}</span>
        <b>× {item.quantity}</b>
      </li>)}</ul>}
      <p className="oo-offer-total"><span>Tổng tiền</span><b>{offer.total}</b></p>
    </div>
    <footer>
      <form action={respondDelivery}>
        <input type="hidden" name="order_id" value={offer.id} />
        <input type="hidden" name="decision" value="decline" />
        <PendingSubmit className="ui-btn ui-btn-danger-quiet" pendingLabel="Đang gửi…">Hủy</PendingSubmit>
      </form>
      <form action={respondDelivery}>
        <input type="hidden" name="order_id" value={offer.id} />
        <input type="hidden" name="decision" value="accept" />
        <PendingSubmit className="ui-btn ui-btn-primary" pendingLabel="Đang gửi…">Nhận đơn</PendingSubmit>
      </form>
    </footer>
  </dialog>;
}
