"use client";

import "../../../components/retail/order-ready-estimate.css";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { isRefundableOrder } from "@/lib/order-refunds";
import BankTransferQr, { type BankTransferDetails } from "@/components/retail/bank-transfer-qr";
import { featureEnabled } from "@/lib/mvp-features";

// Completed orders show a review form per dish while reviews are enabled (src/lib/mvp-features.ts).
const reviewsEnabled = featureEnabled("reviews");

export type OrderItem = {
  order_item_id: string;
  name: string;
  quantity: number;
  unit_price_vnd: number;
  review_status: "pending" | "published" | "hidden" | null;
  /** Current picture of the ordered dish (migration 202612080001); missing on older servers. */
  image_url?: string | null;
};
export type TrackedOrder = {
  public_code: string;
  /** Added by migration 202612080002; missing on older servers. */
  customer_name?: string | null;
  customer_phone?: string | null;
  /** When the order first reached each status ({ confirmed: ISO time, … }), migration 202612080002. */
  status_times?: Record<string, string>;
  /** Set when the guest cancelled the order themselves (migration 202612090001). */
  customer_cancelled_at?: string | null;
  customer_cancel_reason?: string | null;
  status: string;
  store_name: string;
  created_at: string;
  total_vnd: number;
  promotion_code: string | null;
  discount_vnd: number;
  fulfillment: "pickup" | "delivery";
  estimated_ready_at?: string | null;
  delivery_address: string | null;
  delivery_distance_m: number | null;
  delivery_fee_vnd: number;
  payment_method: "cash_on_pickup" | "cash_on_delivery" | "bank_transfer";
  payment_status: "unpaid" | "awaiting_payment" | "paid";
  payment_reference: string | null;
  payment_bank_code: string | null;
  payment_bank_name: string | null;
  payment_account_number: string | null;
  payment_account_name: string | null;
  refunded_at?: string | null;
  refund_amount_vnd?: number | null;
  cancellation_request_status: "none" | "pending" | "approved" | "declined";
  cancellation_request_reason: string | null;
  cancellation_requested_at: string | null;
  cancellation_decided_at: string | null;
  items: OrderItem[];
};

const statusLabels: Record<string, string> = {
  pending: "Chờ cửa hàng xác nhận",
  confirmed: "Cửa hàng đã nhận đơn",
  preparing: "Đang chuẩn bị món",
  ready: "Đơn đã sẵn sàng để nhận",
  out_for_delivery: "Đang giao đến bạn",
  completed: "Đơn đã hoàn tất",
  cancelled: "Đơn đã hủy",
  rejected: "Cửa hàng không thể nhận đơn",
};

export const formatOrderPrice = (price: number) => `${Number(price).toLocaleString("vi-VN")}₫`;
export const isClosedOrder = (status: string) => status === "cancelled" || status === "rejected";
export const orderStatusLabel = (order: Pick<TrackedOrder, "status" | "fulfillment">) =>
  order.status === "ready" && order.fulfillment === "delivery" ? "Đơn đã sẵn sàng giao" : statusLabels[order.status] ?? order.status;

export function orderRefundStatus(order: TrackedOrder) {
  return order.refunded_at !== undefined && isRefundableOrder(order) ? (order.refunded_at ? "refunded" : "pending") : null;
}

/** Still worth refreshing: in progress, awaiting a transfer, or awaiting a refund. */
export function isOrderLive(order: TrackedOrder) {
  return orderRefundStatus(order) === "pending" || (
    !isClosedOrder(order.status) && (order.status !== "completed" || (order.payment_method === "bank_transfer" && order.payment_status !== "paid"))
  );
}

/** Fields compared when a refresh arrives, so an unchanged order keeps its object (no re-render). */
export function orderChanged(current: TrackedOrder, next: TrackedOrder) {
  return current.status !== next.status
    || current.estimated_ready_at !== next.estimated_ready_at
    || current.payment_status !== next.payment_status
    || current.refunded_at !== next.refunded_at
    || current.refund_amount_vnd !== next.refund_amount_vnd
    || current.cancellation_request_status !== next.cancellation_request_status
    || current.cancellation_request_reason !== next.cancellation_request_reason
    || current.cancellation_decided_at !== next.cancellation_decided_at
    || current.items.length !== next.items.length
    || current.items.some((item, index) => item.review_status !== next.items[index]?.review_status);
}

export function paymentStatusLabel(order: TrackedOrder) {
  if (order.payment_status === "paid") return isClosedOrder(order.status) ? "Đã nhận tiền · đơn đã đóng" : "Đã xác nhận";
  return isClosedOrder(order.status) ? "Đơn đã đóng" : "Đang chờ xác nhận chuyển khoản";
}

/**
 * One order in full: status, cancellation request, delivery, dishes (with reviews when enabled),
 * bank transfer QR and totals. `phone` is the number the customer proved with the order code.
 */
export default function TrackedOrderCard({ order, phone, onChange, autoRefresh, className, heading }: {
  order: TrackedOrder;
  phone: string;
  onChange: (next: (current: TrackedOrder) => TrackedOrder) => void;
  autoRefresh?: boolean;
  className?: string;
  heading?: ReactNode;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [reviewMessages, setReviewMessages] = useState<Record<string, string>>({});
  const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({});
  const [submittingReviewId, setSubmittingReviewId] = useState<string | null>(null);
  const [isSubmittingCancellation, setIsSubmittingCancellation] = useState(false);
  const [cancellationError, setCancellationError] = useState("");
  const refundStatus = orderRefundStatus(order);

  async function submitReview(event: FormEvent<HTMLFormElement>, item: OrderItem) {
    event.preventDefault();
    setReviewErrors((current) => ({ ...current, [item.order_item_id]: "" }));
    setSubmittingReviewId(item.order_item_id);
    const formData = new FormData(event.currentTarget);

    try {
      const { error } = await supabase.rpc("create_guest_review", {
        requested_public_code: order.public_code,
        requested_customer_phone: phone,
        requested_order_item_id: item.order_item_id,
        requested_rating: Number(formData.get("rating")),
        requested_body: String(formData.get("body") ?? "").trim(),
      });

      if (error) {
        setReviewErrors((current) => ({ ...current, [item.order_item_id]: "Chưa gửi được đánh giá. Hãy tải lại đơn rồi thử lại." }));
        return;
      }

      onChange((current) => ({
        ...current,
        items: current.items.map((currentItem) => currentItem.order_item_id === item.order_item_id
          ? { ...currentItem, review_status: "pending" }
          : currentItem),
      }));
      setReviewMessages((current) => ({ ...current, [item.order_item_id]: "Đánh giá đã gửi và đang chờ cửa hàng duyệt." }));
    } catch {
      setReviewErrors((current) => ({ ...current, [item.order_item_id]: "Chưa gửi được đánh giá. Hãy tải lại đơn rồi thử lại." }));
    } finally {
      setSubmittingReviewId(null);
    }
  }

  async function cancelOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCancellationError("");
    if (!phone) return;

    setIsSubmittingCancellation(true);
    const formData = new FormData(event.currentTarget);
    try {
      // Only while the store has not confirmed the order; afterwards the guest calls the store (202612090001).
      const reason = String(formData.get("reason") ?? "").trim();
      const { data, error } = await supabase.rpc("guest_cancel_order", {
        requested_public_code: order.public_code,
        requested_customer_phone: phone,
        requested_reason: reason,
      });
      const response = data as { status?: string; cancelled_at?: string | null } | null;

      if (error || response?.status !== "cancelled") {
        setCancellationError(error?.message.includes("cancellation unavailable")
          ? "Cửa hàng đã nhận đơn nên bạn không thể tự hủy. Hãy liên hệ cửa hàng nếu cần hủy."
          : "Chưa hủy được đơn. Hãy tải lại đơn rồi thử lại.");
        return;
      }

      const cancelledAt = response.cancelled_at ?? new Date().toISOString();
      onChange((current) => ({
        ...current,
        status: "cancelled",
        customer_cancelled_at: cancelledAt,
        customer_cancel_reason: reason,
        cancellation_request_status: current.cancellation_request_status === "pending" ? "approved" : current.cancellation_request_status,
      }));
    } catch {
      setCancellationError("Chưa hủy được đơn. Hãy tải lại đơn rồi thử lại.");
    } finally {
      setIsSubmittingCancellation(false);
    }
  }

  return (
    <section className={`tracked-order${className ? ` ${className}` : ""}`} aria-live="polite">
      <header>
        {heading ?? <div><h2>{order.store_name}</h2><span>Mã đơn <b>{order.public_code}</b></span></div>}
        <span className={`status-badge status-${order.status}`}>{orderStatusLabel(order)}</span>
      </header>
      {autoRefresh && <p className="tracking-refresh-note"><span aria-hidden="true">●</span> Trạng thái tự cập nhật mỗi 10 giây khi trang đang mở.</p>}
      <p className="tracked-store">Đặt lúc <time dateTime={order.created_at}>{new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</time></p>
      {order.fulfillment === "pickup" && order.estimated_ready_at && ["confirmed", "preparing"].includes(order.status) && (
        <p className="order-modal-note order-ready-estimate">Dự kiến sẵn sàng lúc <strong><time dateTime={order.estimated_ready_at}>{new Date(order.estimated_ready_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" })}</time></strong></p>
      )}
      {order.cancellation_request_status === "pending" && <div className="tracked-cancellation is-pending" role="status">
        <b>Đã gửi yêu cầu hủy đơn</b>
        {order.cancellation_request_reason && <span>Lý do: {order.cancellation_request_reason}</span>}
        <small>Cửa hàng đang xem xét yêu cầu của bạn.</small>
        {order.payment_method === "bank_transfer" && <small>Nếu bạn đã chuyển khoản, cửa hàng sẽ xử lý việc hoàn tiền thủ công sau khi quyết định.</small>}
      </div>}
      {order.cancellation_request_status === "approved" && !order.customer_cancelled_at && <div className="tracked-cancellation is-approved" role="status">
        <b>Cửa hàng đã chấp nhận yêu cầu hủy</b>
        <span>Đơn hàng đã được đóng.</span>
      </div>}
      {order.cancellation_request_status === "declined" && <div className="tracked-cancellation is-declined" role="status">
        <b>Cửa hàng chưa chấp nhận yêu cầu hủy</b>
        <span>Liên hệ cửa hàng nếu bạn cần hỗ trợ thêm.</span>
      </div>}
      {cancellationError && <p className="order-error" role="alert">{cancellationError}</p>}
      {order.customer_cancelled_at && <div className="tracked-cancellation is-declined" role="status">
        <b>Bạn đã hủy đơn này</b>
        {order.customer_cancel_reason && <span>Lý do: {order.customer_cancel_reason}</span>}
      </div>}
      {order.status === "pending" && <form className="tracked-cancel-form" onSubmit={cancelOrder}>
        <label>Lý do hủy đơn<textarea name="reason" rows={2} minLength={5} maxLength={500} required placeholder="Cho cửa hàng biết lý do bạn muốn hủy đơn" /></label>
        <small>Cửa hàng chưa nhận đơn nên đơn sẽ được hủy ngay.</small>
        <button className="secondary-submit" type="submit" disabled={isSubmittingCancellation}>{isSubmittingCancellation ? "Đang hủy..." : "Hủy đơn"}</button>
      </form>}
      {["confirmed", "preparing", "ready", "out_for_delivery"].includes(order.status) && order.cancellation_request_status !== "pending" && (
        <p className="tracked-store">Cửa hàng đã nhận đơn nên bạn không thể tự hủy. Nếu cần hủy hoặc thay đổi đơn, hãy liên hệ cửa hàng.</p>
      )}
      {order.fulfillment === "delivery" && (
        <div className="tracked-delivery-summary">
          <b>Giao tận nơi</b>
          <span>{order.delivery_address}</span>
          <small>{order.delivery_distance_m == null ? "" : `${(Number(order.delivery_distance_m) / 1000).toFixed(1)} km từ cửa hàng`} · Phí giao {formatOrderPrice(Number(order.delivery_fee_vnd))}</small>
        </div>
      )}
      <h3 className="tracking-items-title">Món đã đặt</h3>
      <ul>
        {order.items.map((item) => (
          <li className="tracked-item" key={item.order_item_id}>
            <div className="tracked-item-row"><span>{item.name} × {item.quantity}</span><b>{formatOrderPrice(item.unit_price_vnd * item.quantity)}</b></div>
            {reviewsEnabled && order.status === "completed" && item.review_status === null && (
              <form className="review-form" onSubmit={(event) => submitReview(event, item)}>
                <label>Đánh giá món<select name="rating" defaultValue="5"><option value="5">★★★★★ · Rất ngon</option><option value="4">★★★★☆ · Ngon</option><option value="3">★★★☆☆ · Bình thường</option><option value="2">★★☆☆☆ · Chưa hài lòng</option><option value="1">★☆☆☆☆ · Không hài lòng</option></select></label>
                <label>Chia sẻ trải nghiệm <span className="optional-label">Không bắt buộc</span><textarea name="body" rows={2} maxLength={1000} placeholder="Món ăn có hợp khẩu vị của bạn không?" /></label>
                {reviewErrors[item.order_item_id] && <p className="order-error" role="alert">{reviewErrors[item.order_item_id]}</p>}
                <button className="secondary-submit review-submit" type="submit" disabled={submittingReviewId === item.order_item_id}>{submittingReviewId === item.order_item_id ? "Đang gửi..." : "Gửi đánh giá"}</button>
              </form>
            )}
            {reviewsEnabled && item.review_status && <p className="review-state">{reviewMessages[item.order_item_id] || (item.review_status === "published" ? "Đánh giá đã được đăng." : item.review_status === "pending" ? "Đánh giá đang chờ cửa hàng duyệt." : "Đánh giá đã gửi tới cửa hàng.")}</p>}
          </li>
        ))}
      </ul>
      {order.payment_method === "bank_transfer" && (
        <section className="tracked-payment" aria-live="polite">
          <div className="tracked-payment-heading">
            <div><small>THANH TOÁN</small><b>Chuyển khoản QR</b></div>
            <span className={order.payment_status === "paid" && refundStatus !== "pending" ? "payment-paid-badge" : "payment-pending-badge"}>
              {refundStatus === "refunded" ? "Đã hoàn tiền" : refundStatus === "pending" ? "Chờ hoàn tiền" : paymentStatusLabel(order)}
            </span>
          </div>
          {order.payment_status !== "paid" && order.status !== "cancelled" && order.status !== "rejected"
            && order.payment_reference && order.payment_bank_code && order.payment_bank_name
            && order.payment_account_number && order.payment_account_name && (
              <BankTransferQr details={{
                bank_code: order.payment_bank_code,
                bank_name: order.payment_bank_name,
                account_number: order.payment_account_number,
                account_name: order.payment_account_name,
                amount: Number(order.total_vnd),
                reference: order.payment_reference,
              } satisfies BankTransferDetails} />
            )}
          {refundStatus === "pending" && <p className="payment-confirmed-note">Cửa hàng đang chờ xử lý hoàn <strong>{formatOrderPrice(order.total_vnd)}</strong> cho bạn.</p>}
          {refundStatus === "refunded" && order.refunded_at && order.refund_amount_vnd != null && (
            <p className="payment-confirmed-note">Cửa hàng xác nhận đã hoàn <strong>{formatOrderPrice(order.refund_amount_vnd)}</strong> lúc <time dateTime={order.refunded_at}>{new Date(order.refunded_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</time>.</p>
          )}
          {!refundStatus && order.payment_status === "paid" && (isClosedOrder(order.status)
            ? <p className="payment-confirmed-note">Cửa hàng đã nhận tiền nhưng đơn đã đóng. Hãy liên hệ cửa hàng để trao đổi việc hoàn tiền.</p>
            : <p className="payment-confirmed-note">Cửa hàng đã xác nhận nhận được khoản chuyển cho đơn này.</p>)}
          {isClosedOrder(order.status) && order.payment_status !== "paid" && <p className="payment-confirmed-note">Đơn đã đóng. Vui lòng liên hệ cửa hàng nếu bạn đã chuyển khoản.</p>}
        </section>
      )}
      {Number(order.discount_vnd) > 0 && <div className="tracked-promotion"><span>Mã {order.promotion_code}</span><strong>−{formatOrderPrice(Number(order.discount_vnd))}</strong></div>}
      <div className="tracked-total"><span>Tổng tiền</span><strong>{formatOrderPrice(order.total_vnd)}</strong></div>
    </section>
  );
}
