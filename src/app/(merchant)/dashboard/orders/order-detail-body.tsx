import Image from "next/image";
import type { ReactNode } from "react";
import OrderBadge from "@/components/ui/order-badge";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { formatPrice } from "../data";
import { describeEvent, orderStatusLabel, paymentMethodLabels, paymentStatusLabels, type OrderDetails, type OrderRow } from "./order-details-data";

const vnTime = (value: string) => new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

/**
 * Content of the order detail dialog: customer, items and prices, hand-over, processing history.
 * The history page shows it read only; the online order board passes its actions as `actions`.
 * `history={false}` leaves out the processing history (a carrier only needs the order and the address).
 */
export default function OrderDetailBody({ order, details, food, actions, history = true }: { order: OrderRow; details: OrderDetails; food: boolean; actions?: ReactNode; history?: boolean }) {
  const items = details.itemsByOrder.get(order.id) ?? [];
  const refund = details.refundsByOrder.get(order.id);
  const cancellationPending = order.cancellation_request_status === "pending";
  const createdAt = vnTime(order.created_at);
  const statusLabel = orderStatusLabel(order, food);
  const paymentLabel = refund ? refund.refunded_at ? "Đã hoàn tiền" : "Chờ hoàn tiền" : paymentStatusLabels[order.payment_status] ?? order.payment_status;
  const distanceLabel = order.delivery_distance_m == null ? "" : `${(Number(order.delivery_distance_m) / 1000).toFixed(1)} km`;
  const cancelReason = details.cancelReasonByOrder.get(order.id);

  return <>
    <div className="order-modal-overview">
      <div><small>Khách hàng</small><b>{order.customer_name}</b>{order.customer_phone ? <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a> : order.fulfillment === "dine_in" && <span>Khách tại bàn</span>}</div>
      <div><small>Trạng thái đơn</small><OrderBadge status={order.status}>{statusLabel}</OrderBadge></div>
      <div><small>Tổng tiền</small><b>{formatPrice(Number(order.total_vnd))}</b></div>
      <div><small>Phương thức thanh toán</small><b>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</b></div>
      <div><small>Trạng thái thanh toán</small><b>{paymentStatusLabels[order.payment_status] ?? order.payment_status}</b>{refund && <span>{paymentLabel}</span>}</div>
      <div><small>Thời gian đặt</small><b>{createdAt}</b></div>
    </div>
    <section className="order-modal-section">
      <h3>{food ? "Món khách đã đặt" : "Sản phẩm trong đơn"}</h3>
      {details.itemsError ? <p className="order-modal-note" role="alert">Chưa tải được danh sách sản phẩm.</p> : items.length ? <ul className="order-modal-item-list">{items.map((item) => <li key={item.id}>
        <div className="merchant-order-item-product">
          <span className="merchant-order-item-image">
            {item.products?.image_url
              ? <Image src={item.products.image_url} width={48} height={48} alt="" unoptimized />
              : <SidebarIcon name="cart" />}
          </span>
          <span>{item.product_name_snapshot}<small className="order-item-unit">{item.quantity} × {formatPrice(Number(item.unit_price_snapshot_vnd))}</small></span>
        </div>
        <b>{formatPrice(Number(item.unit_price_snapshot_vnd) * item.quantity)}</b>
      </li>)}</ul> : <p className="order-modal-note">Không có thông tin sản phẩm.</p>}
      <div className="order-price-breakdown"><div><span>Tiền sản phẩm</span><b>{formatPrice(Number(order.subtotal_vnd))}</b></div><div><span>Giảm giá{order.promotion_code ? ` · ${order.promotion_code}` : ""}</span><b>− {formatPrice(Number(order.discount_vnd ?? 0))}</b></div><div><span>Phí vận chuyển</span><b>{formatPrice(Number(order.delivery_fee_vnd ?? 0))}</b></div></div>
      <div className="order-modal-total"><span>Tổng thanh toán</span><b>{formatPrice(Number(order.total_vnd))}</b></div>
    </section>
    <section className="order-modal-section">
      <h3>Giao nhận và ghi chú</h3>
      <div className="order-modal-facts">
        <div><small>Hình thức nhận</small><b>{order.fulfillment === "delivery" ? "Giao tận nơi" : order.fulfillment === "dine_in" ? "Ăn tại bàn" : "Nhận tại cửa hàng"}</b></div>
        {order.fulfillment === "delivery" && <>
          <div><small>Địa chỉ giao hàng</small><b>{order.delivery_address || "Chưa có địa chỉ"}</b></div>
          <div><small>Khoảng cách · phí giao</small><b>{distanceLabel || "—"} · {formatPrice(Number(order.delivery_fee_vnd))}</b></div>
          {order.delivery_latitude != null && order.delivery_longitude != null && <a className="delivery-map-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.delivery_latitude},${order.delivery_longitude}`)}`} target="_blank" rel="noreferrer">Mở vị trí giao trên bản đồ ↗</a>}
        </>}
        {order.payment_reference && <div><small>Nội dung chuyển khoản</small><b>{order.payment_reference}</b></div>}
        <div><small>Ghi chú khách hàng</small><b>{order.customer_note || "Không có ghi chú"}</b></div>
      </div>
    </section>
    {history && <section className="order-modal-section"><h3>Lịch sử xử lý đơn</h3>
      <ol className="order-history"><li><b>Đơn hàng được tạo</b><time dateTime={order.created_at}>{createdAt}</time></li>{!details.historyError && (details.eventsByOrder.get(order.id) ?? []).map((event) => <li key={event.id}><b>{describeEvent(event)}</b><time dateTime={event.created_at}>{vnTime(event.created_at)}</time></li>)}</ol>
      {details.historyError ? <p className="order-modal-note" role="alert">Chưa tải được lịch sử. Hãy chạy migration 202611180019_order_processing_history.sql.</p> : <p className="order-modal-note">Các thay đổi được ghi nhận từ khi bật tính năng; lịch sử trước đó không được lưu.</p>}
    </section>}
    {(cancellationPending || order.cancellation_request_status === "declined" || order.customer_cancelled_at || refund || cancelReason) && <section className="order-modal-section"><h3>Thông tin xử lý</h3>
      {cancellationPending && <p className="order-modal-note">Khách yêu cầu hủy{order.cancellation_requested_at ? ` · ${vnTime(order.cancellation_requested_at)}` : ""}: {order.cancellation_request_reason || "Không có lý do."}</p>}
      {order.cancellation_request_status === "declined" && <p className="order-modal-note">Yêu cầu hủy gần nhất đã bị từ chối.</p>}
      {order.customer_cancelled_at && <p className="order-modal-note">Khách tự hủy đơn · {vnTime(order.customer_cancelled_at)}: {order.customer_cancel_reason || "Không có lý do."}</p>}
      {cancelReason && <p className="order-modal-note">Quán hủy đơn: {cancelReason}</p>}
      {refund && <p className="order-modal-note">{refund.refunded_at ? `Đã ghi nhận hoàn ${formatPrice(Number(refund.refund_amount_vnd))} lúc ${vnTime(refund.refunded_at)}.` : `Chờ hoàn ${formatPrice(Number(order.total_vnd))}.`}</p>}
    </section>}
    {actions}
  </>;
}
