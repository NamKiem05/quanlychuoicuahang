/**
 * Staff activity of a food store (/dashboard/staff-activity, owner only; decided 2026-12-06): what each
 * member did to orders in a day, read from store_order_events (202611180019), which records every
 * status, payment, cancellation and refund change of an order together with who made it.
 *   - Changes without an actor (online payment confirmations, automatic jobs) are not staff work: left out.
 *   - A guest asking to cancel is not staff work either: only the answer to that request counts.
 *   - An actor who is no longer a member of the store keeps their actions, shown as a former member.
 * Pure functions: no imports, so the unit tests load this file directly.
 */

export type ActivityEvent = {
  id: number;
  order_id: string;
  event_type: string;
  old_value: string | null;
  new_value: string | null;
  actor_id: string | null;
  created_at: string;
};
export type ActivityOrder = { id: string; public_code: string; total_vnd: number; fulfillment: string; table_name_snapshot: string | null };
export type ActivityMember = { id: string; name: string; role: string; avatarUrl?: string | null };

export type ActionKind =
  | "confirmed" | "preparing" | "ready" | "out_for_delivery" | "completed" | "rejected" | "cancelled"
  | "paid" | "payment" | "cancellation_approved" | "cancellation_declined" | "refund";

export const actionLabels: Record<ActionKind, string> = {
  confirmed: "Xác nhận",
  preparing: "Bắt đầu làm",
  ready: "Món xong",
  out_for_delivery: "Mang đi giao",
  completed: "Hoàn tất",
  rejected: "Từ chối đơn",
  cancelled: "Hủy đơn",
  paid: "Thu tiền",
  payment: "Đổi trạng thái thanh toán",
  cancellation_approved: "Đồng ý hủy",
  cancellation_declined: "Không đồng ý hủy",
  refund: "Hoàn tiền",
};

const statusKinds: Record<string, ActionKind> = {
  confirmed: "confirmed", preparing: "preparing", ready: "ready", out_for_delivery: "out_for_delivery",
  completed: "completed", rejected: "rejected", cancelled: "cancelled",
};

/** The staff action an event stands for, or null when it is not staff work. */
export function actionOf(event: Pick<ActivityEvent, "event_type" | "new_value" | "actor_id">): ActionKind | null {
  if (!event.actor_id) return null;
  switch (event.event_type) {
    case "status": return statusKinds[event.new_value ?? ""] ?? null;
    case "payment": return event.new_value === "paid" ? "paid" : "payment";
    case "cancellation": return event.new_value === "approved" ? "cancellation_approved" : event.new_value === "declined" ? "cancellation_declined" : null;
    case "refund": return "refund";
    default: return null;
  }
}

export type ActivityEntry = {
  id: number;
  at: string;
  actorId: string;
  kind: ActionKind;
  orderId: string;
  /** Order code, or null when the order could not be read. */
  code: string | null;
  place: string | null;
  /** Money moved by this action (payment received, refund), else null. */
  amount: number | null;
};

export type MemberActivity = ActivityMember & {
  /** Not a member of the store any more (or never was): shown as a former member. */
  former: boolean;
  actions: number;
  orders: number;
  confirmed: number;
  cooked: number;
  completed: number;
  refused: number;
  collected: { count: number; amount: number };
  refunded: { count: number; amount: number };
  lastAt: string;
};

const placeOf = (order: ActivityOrder) =>
  order.fulfillment === "dine_in" ? order.table_name_snapshot || "Tại bàn" : order.fulfillment === "delivery" ? "Giao hàng" : "Tự đến lấy";

const amountOf = (value: string | null) => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
};

/**
 * The day's activity: one summary per member who did something (most active first), the list of their
 * actions (newest first) and the store totals (an order handled by two members counts once).
 */
export function buildStaffActivity({ events, orders, members }: { events: ActivityEvent[]; orders: ActivityOrder[]; members: ActivityMember[] }) {
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const memberById = new Map(members.map((member) => [member.id, member]));
  const summaries = new Map<string, MemberActivity & { orderIds: Set<string> }>();
  const entries: ActivityEntry[] = [];

  for (const event of events) {
    const kind = actionOf(event);
    if (!kind) continue;
    const actorId = event.actor_id as string;
    const order = orderById.get(event.order_id);
    const amount = kind === "paid" ? Number(order?.total_vnd ?? 0) : kind === "refund" ? amountOf(event.new_value) : null;
    entries.push({ id: event.id, at: event.created_at, actorId, kind, orderId: event.order_id, code: order?.public_code ?? null, place: order ? placeOf(order) : null, amount });

    let summary = summaries.get(actorId);
    if (!summary) {
      const member = memberById.get(actorId);
      summary = {
        id: actorId, name: member?.name || "Người đã rời quán", role: member?.role ?? "", avatarUrl: member?.avatarUrl ?? null, former: !member,
        actions: 0, orders: 0, confirmed: 0, cooked: 0, completed: 0, refused: 0,
        collected: { count: 0, amount: 0 }, refunded: { count: 0, amount: 0 }, lastAt: event.created_at, orderIds: new Set(),
      };
      summaries.set(actorId, summary);
    }
    summary.actions += 1;
    summary.orderIds.add(event.order_id);
    if (event.created_at > summary.lastAt) summary.lastAt = event.created_at;
    if (kind === "confirmed") summary.confirmed += 1;
    else if (kind === "ready") summary.cooked += 1;
    else if (kind === "completed") summary.completed += 1;
    else if (kind === "rejected" || kind === "cancelled" || kind === "cancellation_approved") summary.refused += 1;
    else if (kind === "paid") { summary.collected.count += 1; summary.collected.amount += amount ?? 0; }
    else if (kind === "refund") { summary.refunded.count += 1; summary.refunded.amount += amount ?? 0; }
  }

  const people: MemberActivity[] = [...summaries.values()]
    .map(({ orderIds, ...summary }) => ({ ...summary, orders: orderIds.size }))
    .sort((a, b) => b.actions - a.actions || a.name.localeCompare(b.name, "vi"));
  entries.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
  const totals = {
    actions: entries.length,
    orders: new Set(entries.map((entry) => entry.orderId)).size,
    collected: people.reduce((sum, person) => ({ count: sum.count + person.collected.count, amount: sum.amount + person.collected.amount }), { count: 0, amount: 0 }),
    people: people.length,
  };
  return { people, entries, totals };
}

/** What one member did to an order without anybody else in between, oldest step first. */
export type OrderTurn = { actorId: string; steps: ActivityEntry[] };
export type OrderActivity = { orderId: string; code: string | null; place: string | null; collected: number; refunded: number; turns: OrderTurn[] };

/** The same actions grouped by order. entries come newest first, so the order touched last is on top. */
export function ordersOfDay(entries: ActivityEntry[]): OrderActivity[] {
  const orders = new Map<string, ActivityEntry[]>();
  for (const entry of entries) {
    const steps = orders.get(entry.orderId);
    if (steps) steps.push(entry);
    else orders.set(entry.orderId, [entry]);
  }
  return [...orders.values()].map((newestFirst) => {
    const turns: OrderTurn[] = [];
    let collected = 0, refunded = 0;
    for (const step of newestFirst.toReversed()) {
      if (step.kind === "paid") collected += step.amount ?? 0;
      if (step.kind === "refund") refunded += step.amount ?? 0;
      const last = turns.at(-1);
      if (last?.actorId === step.actorId) last.steps.push(step);
      else turns.push({ actorId: step.actorId, steps: [step] });
    }
    const { orderId, code, place } = newestFirst[0];
    return { orderId, code, place, collected, refunded, turns };
  });
}
