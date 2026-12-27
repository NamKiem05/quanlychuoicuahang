"use client";

import { useState, type ReactNode } from "react";
import { cancelUnfulfilledOrder, confirmBankTransfer, decideOrderCancellation, recordOrderRefund, updateOrderStatus } from "../actions";
import { featureEnabled } from "@/lib/mvp-features";
import { PendingSubmit } from "../table-orders/table-orders-live";
import { canMoveOrder, deliveryHeldByOther, type OrderActor, type StorePermission } from "@/lib/store-permissions";
import PaidCancelButton, { type PaidCustomer } from "../online-orders/paid-cancel-button";

type Props = { food?: boolean; orderId: string; orderCode: string; status: string; fulfillment: string; paymentMethod: string; paymentStatus: string; cancellationPending: boolean; canConfirmTransfer: boolean; canRefund: boolean; owner: boolean;
  /** The member's store permissions; buttons they cannot use are left out (the database refuses them anyway). */
  permissions?: readonly StorePermission[];
  /** Who took the delivery on its way, and the member looking (only they, the owner or a manager finish it). */
  deliveryAssigneeId?: string | null; actor?: OrderActor;
  /** Whether that carrier still delivers, and when they accepted (202612260004, 0007). */
  deliveryAssigneeDelivers?: boolean; deliveryAcceptedAt?: string | null;
  /** Paid by transfer and not refunded: cancelling asks to call the customer first (PaidCancelButton). */
  paidCustomer?: PaidCustomer | null };
/** Every action on one online order, shown in its detail dialog on /dashboard/online-orders. */
export default function OrderDetailActions(props: Props) {
  const can = (permission: StorePermission) => !props.permissions || props.permissions.includes(permission);
  const canCancel = can("orders.process") && ["pending", "confirmed", "preparing"].includes(props.status);
  const order = { fulfillment: props.fulfillment, payment_method: props.paymentMethod, payment_status: props.paymentStatus, delivery_assignee_id: props.deliveryAssigneeId, delivery_accepted_at: props.deliveryAcceptedAt, delivery_assignee_delivers: props.deliveryAssigneeDelivers };
  // On its way with its carrier: only that carrier reports it could not be delivered (202612260007).
  const onTheWay = props.status === "out_for_delivery" && props.fulfillment === "delivery";
  const carrierHere = onTheWay && Boolean(props.actor && props.deliveryAssigneeId === props.actor.userId && props.deliveryAcceptedAt) && can("orders.deliver");
  const canCancelUnfulfilled = carrierHere || (can("orders.process") && (props.status === "ready" || (onTheWay && !deliveryHeldByOther(order, props.actor))));
  // reopen_order_detail: after the action the board opens this dialog again (when the order is still on it).
  function hidden() { return <><input type="hidden" name="order_id" value={props.orderId} /><input type="hidden" name="reopen_order_detail" value="yes" /></>; }
  function statusAction(status: string, label: string, danger = false) {
    if (props.permissions && !canMoveOrder(props.permissions, status, order, props.actor)) return null;
    // A paid order is rejected or cancelled after the call reminder and its own confirmation step.
    const paid = danger && props.paidCustomer;
    return <form action={updateOrderStatus} key={status} onSubmit={(e) => { if (danger && !paid && !window.confirm(`${label} ${props.orderCode}?`)) e.preventDefault(); }}>{hidden()}
      {paid
        ? <PaidCancelButton code={props.orderCode} paid={paid} label={label} verb={status === "rejected" ? "từ chối" : "hủy"} className="is-danger" name="status" value={status} />
        : <PendingSubmit name="status" value={status} className={danger ? "is-danger" : "is-status-next"}>{label}</PendingSubmit>}
    </form>;
  }
  const nextAction = !props.cancellationPending && <>
      {props.status === "pending" && statusAction("confirmed", "Xác nhận đơn")}
      {props.status === "confirmed" && statusAction("preparing", props.food ? "Bắt đầu làm món" : "Chuẩn bị hàng")}
      {props.status === "preparing" && statusAction("ready", props.food ? "Món đã làm xong" : "Đóng gói / sẵn sàng")}
      {props.status === "ready" && (props.fulfillment === "delivery" ? statusAction("out_for_delivery", props.deliveryAssigneeId && props.deliveryAssigneeId === props.actor?.userId ? "Bắt đầu giao" : props.food ? "Đã giao cho tài xế" : "Bàn giao vận chuyển") : statusAction("completed", props.food ? "Khách đã nhận món" : "Hoàn tất đơn"))}
      {props.status === "out_for_delivery" && statusAction("completed", "Xác nhận giao thành công")}
    </>;
  // Kitchen ticket opens in a new tab and starts printing right away.
  const kitchenTicketHref = `/dashboard/orders/${props.orderId}/document?type=kitchen&autoprint=1`;
  const printableStatus = !["rejected", "cancelled"].includes(props.status);
  return <section className="order-modal-section"><h3>Thao tác đơn hàng</h3><div className="merchant-order-detail-actions">
    {nextAction}
    {props.canConfirmTransfer && can("payments.collect") && <form action={confirmBankTransfer}>{hidden()}<button type="submit">Xác nhận đã nhận tiền</button></form>}
    {props.canRefund && props.owner && <form action={recordOrderRefund} onSubmit={(e) => { if (!window.confirm("Chỉ ghi nhận sau khi đã hoàn tiền cho khách. Xác nhận đã hoàn tiền?")) e.preventDefault(); }}>{hidden()}<button type="submit">Ghi nhận đã hoàn tiền</button></form>}
    {featureEnabled("ghn") && props.owner && props.fulfillment === "delivery" && !["pending","rejected"].includes(props.status) && <a href={`/dashboard/orders/${props.orderId}/shipping`}>Vận đơn GHN thử nghiệm</a>}
    {featureEnabled("ghn") && !props.food && props.owner && props.fulfillment === "pickup" && ["confirmed","preparing","ready"].includes(props.status) && <p>Đơn nhận tại cửa hàng không có địa chỉ giao hàng, nên chưa thể tạo vận đơn GHN.</p>}
    {props.food && printableStatus && <a href={kitchenTicketHref} target="_blank" rel="noreferrer">In phiếu bếp</a>}
    <a href={`/dashboard/orders/${props.orderId}/document?type=invoice`} target="_blank" rel="noreferrer">In hóa đơn bán hàng</a>
    {!props.food && <a href={`/dashboard/orders/${props.orderId}/document?type=packing`} target="_blank" rel="noreferrer">In phiếu đóng gói</a>}
    {((props.cancellationPending && can("orders.process")) || canCancel) && (
      <div className="merchant-order-cancellation-actions">
        {props.cancellationPending ? <>
          <form action={decideOrderCancellation} onSubmit={(e) => { if (!window.confirm(`Chấp nhận yêu cầu hủy ${props.orderCode}?`)) e.preventDefault(); }}>
            {hidden()}<button name="decision" value="accept" type="submit" className="is-danger">Chấp nhận yêu cầu hủy</button>
          </form>
          <form action={decideOrderCancellation}>{hidden()}<button name="decision" value="decline" type="submit">Từ chối yêu cầu hủy</button></form>
        </> : <>
          {props.status === "pending" && statusAction("rejected", "Từ chối đơn", true)}
          {statusAction("cancelled", "Hủy đơn", true)}
        </>}
      </div>
    )}
    {!props.cancellationPending && canCancelUnfulfilled && <UnfulfilledCancelForm orderCode={props.orderCode} delivery={props.fulfillment === "delivery"} hidden={hidden()} paidCustomer={props.paidCustomer} />}
  </div></section>;
}

/**
 * Closing an order whose food is ready but could not be handed over: a reason is required. `carrier`:
 * the shipper reporting a failed delivery from their own card (202612260007).
 */
export function UnfulfilledCancelForm({ orderCode, delivery, hidden, carrier = false, paidCustomer = null }: { orderCode: string; delivery: boolean; hidden: ReactNode; carrier?: boolean; paidCustomer?: PaidCustomer | null }) {
  const [reason, setReason] = useState("");
  const presets = delivery
    ? ["Giao hàng không thành công", "Khách từ chối nhận món", "Không liên lạc được khách"]
    : ["Khách không đến lấy món", "Không liên lạc được khách"];
  return <details className="merchant-order-unfulfilled-cancel">
    <summary>{carrier ? "Không giao được? Báo giao không thành công" : delivery ? "Không giao được món? Hủy đơn" : "Khách không đến lấy? Hủy đơn"}</summary>
    <form action={cancelUnfulfilledOrder} onSubmit={(e) => { if (!paidCustomer && !window.confirm(`Hủy đơn ${orderCode}? Món đã làm sẽ không được hoàn lại số phần.`)) e.preventDefault(); }}>
      {hidden}
      <label>Lý do hủy
        <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="" disabled>Chọn lý do</option>
          {presets.map((label) => <option key={label} value={label}>{label}</option>)}
          <option value="other">Lý do khác</option>
        </select>
      </label>
      {reason === "other" && <label>Nhập lý do<input name="reason_other" required minLength={2} maxLength={200} placeholder="Ví dụ: Quán hết nguyên liệu" /></label>}
      {carrier
        ? <p className="dashboard-help">Đơn sẽ bị hủy với lý do bạn chọn. Hãy mang món về quán và báo chủ cửa hàng.</p>
        : <p className="dashboard-help">Món đã làm xong nên số phần không được hoàn lại. Nếu khách đã chuyển khoản, đơn sẽ nằm ở trang Hoàn tiền để chuyển trả.</p>}
      {paidCustomer
        ? <PaidCancelButton code={orderCode} paid={paidCustomer} label={carrier ? "Báo giao không thành công" : "Hủy đơn"} verb="hủy" className={carrier ? "ui-btn ui-btn-danger" : "is-danger"} />
        : <button type="submit" className={carrier ? "ui-btn ui-btn-danger" : "is-danger"}>{carrier ? "Báo giao không thành công" : "Hủy đơn"}</button>}
    </form>
  </details>;
}
