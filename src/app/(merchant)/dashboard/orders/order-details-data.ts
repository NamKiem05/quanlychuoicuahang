import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { isRefundableOrder, orderPaymentState } from "@/lib/order-refunds";
import { formatPrice, orderStatusLabels } from "../data";

/*
 * Data behind the order detail dialog, shared by the order history (read only) and the online order
 * board (where staff act on orders). Every query is bound to the store id of the signed-in member.
 */

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Columns of an order shown in a list row and in its detail dialog. */
export const orderColumns = "id, public_code, customer_name, customer_phone, customer_note, status, fulfillment, delivery_address, delivery_latitude, delivery_longitude, delivery_distance_m, delivery_fee_vnd, payment_method, payment_status, payment_reference, promotion_code, discount_vnd, cancellation_request_status, cancellation_request_reason, cancellation_requested_at, cancellation_decided_at, customer_cancelled_at, customer_cancel_reason, subtotal_vnd, total_vnd, created_at, delivery_assignee_id, delivery_accepted_at";

export type OrderRow = {
  id: string; public_code: string; customer_name: string; customer_phone: string | null; customer_note: string | null;
  status: string; fulfillment: string; delivery_address: string | null; delivery_latitude: number | null;
  delivery_longitude: number | null; delivery_distance_m: number | null; delivery_fee_vnd: number;
  payment_method: string; payment_status: string; payment_reference: string | null; promotion_code: string | null;
  discount_vnd: number | null; cancellation_request_status: string; cancellation_request_reason: string | null;
  cancellation_requested_at: string | null; cancellation_decided_at: string | null;
  /** Set when the guest cancelled the order alone (migration 202612090001). */
  customer_cancelled_at: string | null; customer_cancel_reason: string | null; subtotal_vnd: number; total_vnd: number;
  created_at: string;
  /** The member who took a delivery on its way (migration 202612260002). */
  delivery_assignee_id: string | null;
  /** When that member accepted the delivery (migration 202612260004); null while not answered. */
  delivery_accepted_at: string | null;
};

export type OrderItem = {
  id: string;
  order_id: string;
  product_name_snapshot: string;
  unit_price_snapshot_vnd: number;
  quantity: number;
  products: { image_url: string | null } | null;
};

export type OrderEvent = { id: number; order_id: string; event_type: string; old_value: string | null; new_value: string | null; created_at: string };
export type OrderRefund = { id: string; refunded_at: string | null; refund_amount_vnd: number | null };

export const paymentMethodLabels: Record<string, string> = {
  cash_on_pickup: "Tiền mặt khi nhận tại quán",
  cash_on_delivery: "Tiền mặt khi nhận hàng",
  bank_transfer: "Chuyển khoản QR",
  pay_at_counter: "Trả tại quầy (gọi tại bàn)",
};

export const paymentStatusLabels: Record<string, string> = {
  unpaid: "Chưa thanh toán",
  awaiting_payment: "Chờ cửa hàng xác nhận",
  paid: "Đã xác nhận thanh toán",
};

/** The payment of an order in words; a closed order without money is not "waiting" for it. */
export function paymentLabelOf(order: OrderRow, refund?: OrderRefund) {
  const state = orderPaymentState({ ...order, refunded_at: refund?.refunded_at });
  return { refund_due: "Chờ hoàn tiền", refunded: "Đã hoàn tiền", not_collected: "Chưa nhận tiền" }[state as string] ?? paymentStatusLabels[state] ?? state;
}

export function describeEvent(event: OrderEvent) {
  const value = event.new_value ?? "";
  if (event.event_type === "status") return `Trạng thái đơn: ${orderStatusLabels[value] ?? value}`;
  if (event.event_type === "payment") return `Thanh toán: ${paymentStatusLabels[value] ?? value}`;
  if (event.event_type === "cancellation") return `Yêu cầu hủy: ${{ pending: "Chờ xử lý", accepted: "Đã chấp nhận", approved: "Đã chấp nhận", declined: "Đã từ chối" }[value] ?? value}`;
  if (event.event_type === "delivery_accepted") return `Người giao nhận đơn: ${value || "Nhân viên"}`;
  if (event.event_type === "delivery_declined") return `Người giao từ chối: ${value || "Nhân viên"}`;
  if (event.event_type === "delivery") return `Đổi người giao: ${event.old_value ? `${event.old_value} → ` : ""}${value || "Nhân viên"}`;
  if (event.event_type === "refund") return `Đã ghi nhận hoàn tiền${value && Number.isFinite(Number(value)) ? ` · ${formatPrice(Number(value))}` : ""}`;
  return "Đơn hàng được cập nhật";
}

/** Status shown for an order; food stores name the kitchen steps and the hand-over. */
export function orderStatusLabel(order: Pick<OrderRow, "status" | "fulfillment">, food: boolean) {
  if (order.status === "ready") {
    if (!food) return order.fulfillment === "delivery" ? "Sẵn sàng giao" : orderStatusLabels.ready;
    return order.fulfillment === "delivery" ? "Chờ giao cho tài xế" : order.fulfillment === "dine_in" ? "Chờ mang ra bàn" : "Chờ khách lấy món";
  }
  if (food && order.status === "confirmed") return "Chờ làm món";
  if (food && order.status === "preparing") return "Đang làm món";
  return orderStatusLabels[order.status] ?? order.status;
}

/** Items, refunds, processing history and store cancel reasons of the given orders. */
export async function loadOrderDetails(supabase: Supabase, storeId: string, orders: OrderRow[]) {
  const orderIds = orders.map((order) => order.id);
  // Refund columns are read only for orders that can have a refund (cancelled transfers).
  const refundableIds = orders.filter(isRefundableOrder).map((order) => order.id);
  const cancelledIds = orders.filter((order) => order.status === "cancelled").map((order) => order.id);
  if (!orderIds.length) {
    return { itemsByOrder: new Map<string, OrderItem[]>(), itemsError: false, refundsByOrder: new Map<string, OrderRefund>(), refundsError: false, eventsByOrder: new Map<string, OrderEvent[]>(), historyError: false, cancelReasonByOrder: new Map<string, string>() };
  }

  async function loadEvents() {
    const events: OrderEvent[] = [];
    for (let offset = 0; ; offset += 1000) {
      const result = await supabase.from("store_order_events").select("id, order_id, event_type, old_value, new_value, created_at")
        .eq("store_id", storeId).in("order_id", orderIds).order("created_at").order("id").range(offset, offset + 999);
      if (result.error) return { events, historyError: true };
      events.push(...result.data as OrderEvent[]);
      if (result.data.length < 1000) return { events, historyError: false };
    }
  }

  const [{ events, historyError }, itemsResult, refundsResult, cancelReasonsResult] = await Promise.all([
    loadEvents(),
    supabase.from("order_items").select("id, order_id, product_name_snapshot, unit_price_snapshot_vnd, quantity, products(image_url)")
      .eq("store_id", storeId).in("order_id", orderIds).order("created_at").overrideTypes<OrderItem[], { merge: false }>(),
    refundableIds.length
      ? supabase.from("orders").select("id, refunded_at, refund_amount_vnd").eq("store_id", storeId).in("id", refundableIds)
      : { data: [] as OrderRefund[], error: null },
    // Separate query: before migration 202611300002 the column is missing and no reason is shown.
    cancelledIds.length
      ? supabase.from("orders").select("id, store_cancel_reason").eq("store_id", storeId).in("id", cancelledIds).not("store_cancel_reason", "is", null)
      : { data: [] as { id: string; store_cancel_reason: string }[], error: null },
  ]);

  const group = <T extends { order_id: string }>(rows: T[]) => rows.reduce((map, row) => map.set(row.order_id, [...(map.get(row.order_id) ?? []), row]), new Map<string, T[]>());
  return {
    itemsByOrder: group(itemsResult.data ?? []),
    itemsError: Boolean(itemsResult.error),
    refundsByOrder: new Map(((refundsResult.data ?? []) as OrderRefund[]).map((row) => [row.id, row])),
    refundsError: Boolean(refundsResult.error),
    eventsByOrder: group(events),
    historyError,
    cancelReasonByOrder: new Map((cancelReasonsResult.data ?? []).map((row) => [row.id, String(row.store_cancel_reason)])),
  };
}

export type OrderDetails = Awaited<ReturnType<typeof loadOrderDetails>>;
