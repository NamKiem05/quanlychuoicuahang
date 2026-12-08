/**
 * Which order notices (bell, sound, browser notification) each staff member gets, by permission
 * (store staff roles, src/lib/store-permissions.ts). Decided 2026-12-06:
 *   new_order, cancellation_request  -> whoever takes orders (orders.process)
 *   to_cook (an order reaches the kitchen: confirmed) -> kitchen staff (orders.kitchen without orders.process;
 *            the counter confirmed it themselves, so they do not need it)
 *   ready (dishes done) -> whoever hands over (orders.handover); for a delivery also the shipper (orders.deliver)
 *   customer_cancelled (the guest cancelled alone, 202612090001) -> the counter and the kitchen, so cooking stops
 * Nobody is told about a step they took themselves (checked by the bell with the event's actor).
 * No imports, so the unit tests load this file directly.
 */
export type NoticeKind = "new_order" | "cancellation_request" | "to_cook" | "ready" | "customer_cancelled";

/** The notice a status change leads to, if any. */
export function noticeKindForStatus(status: string | null | undefined): NoticeKind | null {
  if (status === "confirmed") return "to_cook";
  if (status === "ready") return "ready";
  return null;
}

export function wantsOrderNotice(permissions: readonly string[], kind: NoticeKind, fulfillment: string | null | undefined) {
  const has = (permission: string) => permissions.includes(permission);
  switch (kind) {
    case "new_order":
    case "cancellation_request":
      return has("orders.process");
    case "to_cook":
      return has("orders.kitchen") && !has("orders.process");
    case "ready":
      return has("orders.handover") || (fulfillment === "delivery" && has("orders.deliver"));
    case "customer_cancelled":
      return has("orders.process") || has("orders.kitchen");
  }
}

