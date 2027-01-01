export const closedOrderStatuses = ["cancelled", "rejected"];

/**
 * What to tell people about an order's money. Cancelling keeps payment_status as it was (a late transfer must
 * still be matched), so a closed order without money is "not_collected", never "waiting for the payment".
 */
export function orderPaymentState(order: { status: string; payment_method: string; payment_status: string; total_vnd: number; refunded_at?: string | null }) {
  if (isRefundableOrder(order)) return order.refunded_at ? "refunded" : "refund_due";
  if (order.payment_status === "paid") return "paid";
  if (closedOrderStatuses.includes(order.status)) return "not_collected";
  return order.payment_status === "awaiting_payment" ? "awaiting_payment" : "unpaid";
}

export function isRefundableOrder(order: {
  status: string;
  payment_method: string;
  payment_status: string;
  total_vnd: number;
}) {
  return (order.status === "cancelled" || order.status === "rejected")
    && order.payment_method === "bank_transfer"
    && order.payment_status === "paid"
    && Number(order.total_vnd) > 0;
}
