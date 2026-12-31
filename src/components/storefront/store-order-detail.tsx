"use client";

import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import RefundAccountBox, { RefundAccountFields, readRefundAccount, refundAccountFailure } from "@/components/storefront/refund-account";
import RefundReceipts from "@/components/storefront/refund-receipts";
import type { RefundAccountInput } from "@/lib/refund-account";
import BankTransferQr, { type BankTransferDetails } from "@/components/retail/bank-transfer-qr";
import StoreOrderReviews from "@/components/storefront/store-order-reviews";
import { featureEnabled } from "@/lib/mvp-features";
import { isOrderLookupBlocked, orderLookupBlockedMessage } from "@/lib/order-lookup";
import {
  formatOrderPrice, isClosedOrder, orderRefundStatus, orderStatusLabel, paymentStatusLabel, type TrackedOrder,
} from "@/app/(storefront)/track-order/tracked-order-card";

type Step = { label: string; icon: "check" | "pot" | "truck" | "bag" | "home"; at: string | null };

/** Reasons offered in the cancel dialog; "Lý do khác" asks the guest to type one. */
const cancelReasons = ["Tôi đặt nhầm món", "Tôi muốn thay đổi món hoặc số lượng", "Tôi muốn đổi địa chỉ hoặc giờ nhận", "Tôi đợi quá lâu", "Tôi không còn nhu cầu"];
const otherReason = "Lý do khác";

const formatTime = (iso: string, withDate = true) => new Date(iso).toLocaleString("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", ...(withDate ? { day: "2-digit", month: "2-digit", year: "numeric" } : {}),
});
const formatDay = (iso: string) => {
  const parts = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit" }).formatToParts(new Date(iso));
  return `${parts.find((part) => part.type === "day")?.value}/${parts.find((part) => part.type === "month")?.value}`;
};

/** Short status for the pill next to the order code (the full wording is in orderStatusLabel). */
function shortStatus(order: TrackedOrder) {
  const delivery = order.fulfillment === "delivery";
  return ({
    pending: "Chờ xác nhận", confirmed: "Đã nhận đơn", preparing: "Đang chuẩn bị", ready: delivery ? "Chờ giao" : "Sẵn sàng",
    out_for_delivery: "Đang giao", completed: delivery ? "Đã giao" : "Hoàn tất", cancelled: "Đã hủy", rejected: "Bị từ chối",
  } as Record<string, string>)[order.status] ?? orderStatusLabel(order);
}

/**
 * Progress steps and how far the order got. Delivery: placed → preparing → on the way → delivered;
 * pickup: placed → preparing → ready → picked up. Times come from status_times (the first time each
 * status was reached); a step reached before that history existed simply shows no time.
 */
function orderProgress(order: TrackedOrder): { steps: Step[]; current: number } {
  const times = order.status_times ?? {};
  const earliest = (...statuses: string[]) => statuses.map((status) => times[status]).filter(Boolean).sort()[0] ?? null;
  const delivery = order.fulfillment === "delivery";
  const steps: Step[] = [
    { label: "Đã đặt hàng", icon: "check", at: order.created_at },
    { label: "Đang chuẩn bị", icon: "pot", at: earliest("confirmed", "preparing") },
    delivery
      ? { label: "Đang giao", icon: "truck", at: earliest("out_for_delivery") }
      : { label: "Sẵn sàng", icon: "bag", at: earliest("ready") },
    { label: delivery ? "Đã giao" : "Đã nhận", icon: "home", at: earliest("completed") },
  ];
  const current = {
    pending: 0, confirmed: 1, preparing: 1, ready: delivery ? 1 : 2, out_for_delivery: 2, completed: 3,
  }[order.status] ?? 0;
  return { steps, current };
}

function StepIcon({ name }: { name: Step["icon"] }) {
  const paths: Record<Step["icon"], ReactNode> = {
    check: <path d="m6 12.5 4 4 8-9" />,
    pot: <><path d="M4 10h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z" /><path d="M2 10h20M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2" /></>,
    truck: <><path d="M2 6h11v10H2zM13 9h4l3 3v4h-7" /><circle cx="6" cy="17" r="1.8" /><circle cx="16.5" cy="17" r="1.8" /></>,
    bag: <><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
    home: <><path d="m3 11 9-7 9 7" /><path d="M5 10v10h14V10" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

const SectionIcon = ({ d }: { d: string }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const icons = {
  pin: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  cart: "M3 4h2l2.4 11h10.2L20 7H6.2 M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
  phone: "M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z",
  card: "M3 6h18v12H3z M3 10h18",
  store: "M4 9l1.5-5h13L20 9 M4 9h16v2a2.7 2.7 0 0 1-5.3 0 2.7 2.7 0 0 1-5.4 0A2.7 2.7 0 0 1 4 11z M5 13v7h14v-7 M10 20v-4h4v4",
  back: "M15 5l-7 7 7 7",
};

/** Name, phone (tap to call) and address (optionally opening Google Maps) of one end of an order. */
function ContactLines({ name, phone, address, mapLink }: { name: string | null; phone: string | null; address: string | null; mapLink?: boolean }) {
  // mapLink marks the store side, which also gets the store icon.
  return (
    <ul className="sf-od-info">
      {name && <li><SectionIcon d={mapLink ? icons.store : icons.user} /><b>{name}</b></li>}
      {phone && <li><SectionIcon d={icons.phone} /><a href={`tel:${phone.replace(/[^0-9+]/g, "")}`}>{phone}</a></li>}
      {address && <li><SectionIcon d={icons.pin} />{mapLink
        ? <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer">{address}</a>
        : address}</li>}
    </ul>
  );
}

/**
 * The guest may cancel only while the store has not confirmed the order (decided 2026-12-08, checked again by
 * guest_cancel_order). Once confirmed, the guest calls the store and the store cancels it. Dine-in orders
 * never reach this page.
 */
const canGuestCancel = (order: TrackedOrder) => order.status === "pending";
const reviewsEnabled = featureEnabled("reviews");

/**
 * One order on the store's own website, opened from its "Đơn hàng" page: status and progress,
 * delivery details, dishes and totals, transfer QR, and cancelling while not confirmed (canGuestCancel).
 */
export default function StoreOrderDetail({ order, phone, store, onBack, onChange }: {
  order: TrackedOrder;
  phone: string;
  store: { name: string; phone: string | null; address: string | null };
  onBack: () => void;
  onChange: (update: (current: TrackedOrder) => TrackedOrder) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const accountRef = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  // Paid transfer: the reason first, then a second dialog for the refund account (decided 2026-12-27).
  const [chosenReason, setChosenReason] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const closed = isClosedOrder(order.status);
  const { steps, current } = orderProgress(order);
  const delivery = order.fulfillment === "delivery";
  const subtotal = order.items.reduce((sum, item) => sum + item.unit_price_vnd * item.quantity, 0);
  const refundStatus = orderRefundStatus(order);
  const canCancel = canGuestCancel(order);
  // A paid transfer is cancelled only with the account to send the money back to (202612270001).
  const paidTransfer = order.payment_method === "bank_transfer" && order.payment_status === "paid" && Number(order.total_vnd) > 0;
  const callStore = store.phone ? `tel:${store.phone.replace(/[^0-9+]/g, "")}` : null;
  const tone = closed ? "is-closed" : order.status === "completed" ? "is-done" : "is-live";

  function openCancel() {
    setReason("");
    setCancelError("");
    dialogRef.current?.showModal();
  }

  async function submitCancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const text = reason === otherReason ? String(formData.get("other") ?? "").trim() : reason;
    if (text.length < 5) {
      setCancelError(reason === otherReason ? "Hãy viết lý do (ít nhất 5 ký tự)." : "Hãy chọn một lý do.");
      return;
    }
    setCancelError("");
    if (paidTransfer) {
      setChosenReason(text);
      dialogRef.current?.close();
      accountRef.current?.showModal();
      return;
    }
    setCancelling(true);
    await cancelNow(text, null);
  }

  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const read = readRefundAccount(new FormData(event.currentTarget));
    if ("error" in read) { setCancelError(read.error); return; }
    setCancelError("");
    setCancelling(true);
    await cancelNow(chosenReason, read.value);
  }

  function backToReason() {
    setCancelError("");
    accountRef.current?.close();
    dialogRef.current?.showModal();
  }

  async function cancelNow(text: string, account: RefundAccountInput | null) {
    try {
      const { data, error } = await supabase.rpc("guest_cancel_order", {
        requested_public_code: order.public_code, requested_customer_phone: phone, requested_reason: text,
        requested_holder_name: account?.holder ?? null, requested_account_number: account?.account ?? null, requested_bank_code: account?.bank ?? null,
      });
      const response = data as { status?: string; cancelled_at?: string | null } | null;
      if (error || response?.status !== "cancelled") {
        const detail = error?.message ?? "";
        setCancelError(isOrderLookupBlocked(error) ? orderLookupBlockedMessage : detail.includes("cancellation unavailable")
          ? `Cửa hàng vừa nhận đơn nên bạn không thể tự hủy nữa.${store.phone ? ` Hãy gọi quán ${store.phone} nếu cần hủy.` : ""}`
          : detail.includes("refund account") ? refundAccountFailure(detail) : "Chưa hủy được đơn. Hãy thử lại.");
        return;
      }
      const cancelledAt = response.cancelled_at ?? new Date().toISOString();
      onChange((currentOrder) => ({
        ...currentOrder,
        status: "cancelled",
        customer_cancelled_at: cancelledAt,
        customer_cancel_reason: text,
        status_times: { ...currentOrder.status_times, cancelled: cancelledAt },
        cancellation_request_status: currentOrder.cancellation_request_status === "pending" ? "approved" : currentOrder.cancellation_request_status,
      }));
      dialogRef.current?.close();
      accountRef.current?.close();
    } catch {
      setCancelError("Chưa hủy được đơn. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="sf-order-detail-page">
      <button type="button" className="sf-order-back" onClick={onBack}><SectionIcon d={icons.back} />Đơn hàng của bạn</button>

      <section className={`sf-od-card sf-od-status ${tone}`} aria-live="polite">
        <header>
          <span className="sf-od-status-icon" aria-hidden="true">
            {closed ? <svg viewBox="0 0 24 24"><path d="M8 8l8 8M16 8l-8 8" /></svg> : <svg viewBox="0 0 24 24"><path d="m7 12.5 3.5 3.5 6.5-7" /></svg>}
          </span>
          <span className="sf-od-title">
            <h2>Đơn hàng: <span>{order.public_code}</span></h2>
            <small>Đặt lúc: <time dateTime={order.created_at}>{formatTime(order.created_at)}</time></small>
          </span>
          <span className="sf-od-pill" title={orderStatusLabel(order)}>{shortStatus(order)}</span>
        </header>
        {closed ? (
          <p className="sf-od-closed-note">
            {order.status === "rejected" ? "Cửa hàng không thể nhận đơn này." : order.customer_cancelled_at ? "Bạn đã hủy đơn này." : "Đơn hàng đã được hủy."}
            {order.status_times?.[order.status] && <> Lúc <time dateTime={order.status_times[order.status]}>{formatTime(order.status_times[order.status])}</time>.</>}
            {order.customer_cancel_reason && <> Lý do: {order.customer_cancel_reason}.</>}
          </p>
        ) : (
          <ol className="sf-od-steps" aria-label="Tiến trình đơn hàng">
            {steps.map((step, index) => {
              const state = index < current || order.status === "completed" ? "is-done" : index === current ? "is-current" : "is-next";
              return (
                <li key={step.label} className={state} aria-current={index === current && order.status !== "completed" ? "step" : undefined}>
                  <span className="sf-od-step-dot"><StepIcon name={state === "is-done" ? "check" : step.icon} /></span>
                  <b>{step.label}</b>
                  {index <= current && step.at && <small><time dateTime={step.at}>{formatTime(step.at, false)}<br />{formatDay(step.at)}</time></small>}
                </li>
              );
            })}
          </ol>
        )}
        {!delivery && order.estimated_ready_at && ["confirmed", "preparing"].includes(order.status) && (
          <p className="sf-od-eta">Dự kiến sẵn sàng lúc <strong><time dateTime={order.estimated_ready_at}>{formatTime(order.estimated_ready_at)}</time></strong></p>
        )}
      </section>

      {order.cancellation_request_status === "pending" && <div className="tracked-cancellation is-pending" role="status">
        <b>Đã gửi yêu cầu hủy đơn</b>
        {order.cancellation_request_reason && <span>Lý do: {order.cancellation_request_reason}</span>}
        <small>Cửa hàng đang xem xét yêu cầu của bạn.</small>
        {order.payment_method === "bank_transfer" && <small>Nếu bạn đã chuyển khoản, cửa hàng sẽ hoàn tiền sau khi chấp nhận hủy.</small>}
      </div>}
      {order.cancellation_request_status === "approved" && !order.customer_cancelled_at && <div className="tracked-cancellation is-approved" role="status"><b>Cửa hàng đã chấp nhận yêu cầu hủy</b><span>Đơn hàng đã được đóng.</span></div>}
      {order.cancellation_request_status === "declined" && <div className="tracked-cancellation is-declined" role="status"><b>Cửa hàng chưa chấp nhận yêu cầu hủy</b><span>Liên hệ cửa hàng nếu bạn cần hỗ trợ thêm.</span>{callStore && <a className="sf-od-call" href={callStore}>Gọi quán {store.phone}</a>}</div>}

      <section className="sf-od-card">
        <h3><span className="sf-od-head-icon"><SectionIcon d={icons.pin} /></span>{delivery ? "Thông tin giao hàng" : "Thông tin nhận hàng"}</h3>
        {delivery ? (
          <ol className="sf-od-route">
            <li>
              <span className="sf-od-route-mark is-from" aria-hidden="true"><SectionIcon d={icons.store} /></span>
              <small>Từ</small>
              <ContactLines name={store.name} phone={store.phone} address={store.address} mapLink />
            </li>
            <li>
              <span className="sf-od-route-mark is-to" aria-hidden="true"><SectionIcon d={icons.pin} /></span>
              <small>Đến</small>
              <ContactLines name={order.customer_name ?? null} phone={order.customer_phone ?? phone} address={order.delivery_address} />
            </li>
          </ol>
        ) : (
          <div className="sf-od-pickup">
            <small>Nhận tại quán</small>
            <ContactLines name={store.name} phone={store.phone} address={store.address} mapLink />
          </div>
        )}
      </section>

      <section className="sf-od-card">
        <h3><span className="sf-od-head-icon"><SectionIcon d={icons.cart} /></span>Chi tiết đơn hàng</h3>
        <ul className="sf-od-items">
          {order.items.map((item) => (
            <li key={item.order_item_id}>
              <span className="sf-od-thumb">
                {item.image_url
                  ? <Image src={item.image_url} alt="" fill sizes="56px" unoptimized />
                  : <span aria-hidden="true">{item.name.trim().charAt(0).toUpperCase()}</span>}
              </span>
              <span className="sf-od-item-name"><b>{item.name}</b><small>x{item.quantity}</small></span>
              <b className="sf-od-item-price">{formatOrderPrice(item.unit_price_vnd * item.quantity)}</b>
            </li>
          ))}
        </ul>
        <dl className="sf-od-totals">
          <div><dt>Tạm tính</dt><dd>{formatOrderPrice(subtotal)}</dd></div>
          {delivery && <div><dt>Phí giao hàng</dt><dd>{formatOrderPrice(Number(order.delivery_fee_vnd))}</dd></div>}
          {Number(order.discount_vnd) > 0 && <div><dt>Giảm giá{order.promotion_code ? ` (${order.promotion_code})` : ""}</dt><dd>−{formatOrderPrice(Number(order.discount_vnd))}</dd></div>}
          <div className="sf-od-grand"><dt>Tổng thanh toán</dt><dd>{formatOrderPrice(order.total_vnd)}</dd></div>
        </dl>
      </section>

      {reviewsEnabled && order.status === "completed" && order.items.length > 0 && <StoreOrderReviews className="sf-od-card" order={order} phone={phone} onChange={onChange} />}

      <section className="sf-od-card">
        <h3><span className="sf-od-head-icon"><SectionIcon d={icons.card} /></span>Thanh toán</h3>
        <p className="sf-od-payment">
          <span>{order.payment_method === "bank_transfer" ? "Chuyển khoản QR" : delivery ? "Tiền mặt khi nhận hàng" : "Tiền mặt tại quán"}</span>
          {order.payment_method === "bank_transfer" && <b className={order.payment_status === "paid" && refundStatus !== "pending" ? "is-paid" : undefined}>
            {refundStatus === "refunded" ? "Đã hoàn tiền" : refundStatus === "pending" ? "Chờ hoàn tiền" : paymentStatusLabel(order)}
          </b>}
        </p>
        {order.payment_method === "bank_transfer" && order.payment_status !== "paid" && !closed
          && order.payment_reference && order.payment_bank_code && order.payment_bank_name && order.payment_account_number && order.payment_account_name && (
            <BankTransferQr details={{
              bank_code: order.payment_bank_code, bank_name: order.payment_bank_name, account_number: order.payment_account_number,
              account_name: order.payment_account_name, amount: Number(order.total_vnd), reference: order.payment_reference,
            } satisfies BankTransferDetails} />
          )}
        {closed && order.payment_method === "bank_transfer" && order.payment_status !== "paid" && <p className="sf-od-note">Đơn đã đóng. Vui lòng liên hệ cửa hàng nếu bạn đã chuyển khoản.</p>}
        {refundStatus && <RefundAccountBox code={order.public_code} phone={phone} refunded={refundStatus === "refunded"} />}
        {order.payment_status === "paid" && <RefundReceipts code={order.public_code} phone={phone} />}
        {!refundStatus && closed && order.payment_status === "paid" && <p className="sf-od-note">Cửa hàng đã nhận tiền nhưng đơn đã đóng. Hãy liên hệ cửa hàng để trao đổi việc hoàn tiền.</p>}
      </section>

      {canCancel && <button type="button" className="sf-od-cancel" onClick={openCancel}>Hủy đơn</button>}
      {["confirmed", "preparing", "ready", "out_for_delivery"].includes(order.status) && order.cancellation_request_status !== "pending" && (callStore ? <>
        <a className="sf-od-cancel" href={callStore}><SectionIcon d={icons.phone} />Liên hệ quán để hủy đơn</a>
        <p className="sf-od-cancel-note">Cửa hàng đã nhận đơn nên bạn không thể tự hủy. Bấm để gọi {store.phone}.</p>
      </> : <p className="sf-od-cancel-note">Cửa hàng đã nhận đơn nên bạn không thể tự hủy. Nếu cần hủy hoặc thay đổi đơn, hãy liên hệ cửa hàng.</p>)}

      <dialog ref={dialogRef} className="sf-cancel-dialog" aria-labelledby="sf-cancel-title" onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <form onSubmit={submitCancel}>
          <h2 id="sf-cancel-title">Bạn muốn hủy đơn {order.public_code}?</h2>
          <p>Cửa hàng chưa nhận đơn nên đơn sẽ được hủy ngay. Chọn lý do để cửa hàng biết.
            {paidTransfer && " Bạn đã chuyển khoản, bước tiếp theo bạn nhập tài khoản để cửa hàng hoàn lại tiền."}</p>
          <fieldset>
            <legend>Lý do hủy đơn</legend>
            {[...cancelReasons, otherReason].map((option) => (
              <label key={option} className={reason === option ? "is-selected" : undefined}>
                <input type="radio" name="reason" value={option} checked={reason === option} onChange={() => setReason(option)} />
                {option}
              </label>
            ))}
          </fieldset>
          {reason === otherReason && <textarea name="other" rows={3} minLength={5} maxLength={500} placeholder="Viết lý do của bạn" autoFocus />}
          {cancelError && <p className="order-error" role="alert">{cancelError}</p>}
          <div className="sf-cancel-actions">
            <button type="button" onClick={() => dialogRef.current?.close()}>Không hủy</button>
            <button type="submit" className="is-danger" disabled={cancelling || !reason}>{cancelling ? "Đang hủy…" : paidTransfer ? "Tiếp tục" : "Hủy đơn"}</button>
          </div>
        </form>
      </dialog>

      {paidTransfer && <dialog ref={accountRef} className="sf-cancel-dialog" aria-labelledby="sf-account-title" onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <form onSubmit={submitAccount}>
          <h2 id="sf-account-title">Tài khoản nhận hoàn tiền</h2>
          <p>Cửa hàng sẽ chuyển trả <b>{formatOrderPrice(order.total_vnd)}</b> vào tài khoản này. Chỉ chủ cửa hàng xem được số tài khoản đầy đủ.</p>
          <RefundAccountFields />
          {cancelError && <p className="order-error" role="alert">{cancelError}</p>}
          <div className="sf-cancel-actions">
            <button type="button" onClick={backToReason} disabled={cancelling}>Quay lại</button>
            <button type="submit" className="is-danger" disabled={cancelling}>{cancelling ? "Đang hủy…" : "Hủy đơn"}</button>
          </div>
        </form>
      </dialog>}
    </div>
  );
}
