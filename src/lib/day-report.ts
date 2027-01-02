/**
 * End-of-day report of a food store (/dashboard/end-of-day and its Excel export).
 *
 * Money is counted when it was received: paid orders whose payment_confirmed_at falls in the day
 * (Vietnam time), cancelled or rejected orders left out (same rule as the overview revenue). Each paid
 * order goes to the shift whose time range holds its payment time. Dine-in bills ("pay_at_counter")
 * are split by orders.counter_payment_method (202612040005); bills paid before it are "not recorded".
 * Pure functions: no database or framework import, so the node test runner loads this file directly.
 */

export type ReportShift = { name: string; start: string; end: string };

export type ReportOrder = {
  id: string;
  public_code: string;
  customer_name: string;
  status: string;
  fulfillment: string;
  payment_method: string;
  counter_payment_method?: string | null;
  subtotal_vnd: number;
  discount_vnd: number;
  delivery_fee_vnd: number;
  total_vnd: number;
  created_at: string;
  payment_confirmed_at: string;
  table_name_snapshot?: string | null;
};

/** Orders placed during the day, whatever their payment: what was done and what is still unpaid. */
export type PlacedOrder = { status: string; payment_status: string; total_vnd: number };
export type ReportItem = { order_id: string; product_name_snapshot: string; quantity: number; unit_price_snapshot_vnd: number };

export const maxShifts = 6;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const cancelled = new Set(["cancelled", "rejected"]);

/** Detailed payment methods, in display order. `group` is what the cash drawer reconciliation needs. */
export const paymentMethods = [
  { key: "cash_on_pickup", label: "Tiền mặt tại quán", group: "cash" },
  { key: "cash_on_delivery", label: "Tiền mặt khi giao", group: "cash" },
  { key: "counter_cash", label: "Tại bàn · tiền mặt", group: "cash" },
  { key: "bank_transfer", label: "Chuyển khoản QR (đặt online)", group: "transfer" },
  { key: "counter_bank_transfer", label: "Tại bàn · chuyển khoản", group: "transfer" },
  { key: "counter_unknown", label: "Tại bàn · chưa ghi cách trả", group: "unknown" },
] as const;
export type PaymentGroup = (typeof paymentMethods)[number]["group"];
export const paymentGroupLabels: Record<PaymentGroup, string> = { cash: "Tiền mặt", transfer: "Chuyển khoản", unknown: "Chưa ghi nhận" };
export const fulfillmentLabels: Record<string, string> = { delivery: "Giao hàng", pickup: "Nhận tại quán", dine_in: "Tại bàn" };

export function paymentKey(order: Pick<ReportOrder, "payment_method" | "counter_payment_method">) {
  if (order.payment_method !== "pay_at_counter") return order.payment_method;
  return order.counter_payment_method === "cash" ? "counter_cash"
    : order.counter_payment_method === "bank_transfer" ? "counter_bank_transfer" : "counter_unknown";
}

export function paymentGroup(key: string): PaymentGroup {
  return paymentMethods.find((method) => method.key === key)?.group ?? "unknown";
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The minutes covered by a shift, as [start, end) ranges within one day (an overnight shift gives two). */
function ranges(shift: ReportShift): [number, number][] {
  const start = toMinutes(shift.start);
  const end = toMinutes(shift.end);
  return start < end ? [[start, end]] : [[start, 1440], [0, end]];
}

/** Shifts read from the database; malformed entries are dropped (the database refuses them anyway). */
export function parseShifts(value: unknown): ReportShift[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const { name, start, end } = entry as Record<string, unknown>;
    return typeof name === "string" && name.trim() && typeof start === "string" && typeof end === "string"
      && timePattern.test(start) && timePattern.test(end) && start !== end ? [{ name: name.trim(), start, end }] : [];
  }).slice(0, maxShifts);
}

/** Owner input: the error to show, or the shifts to save. Overlapping shifts are refused. */
export function validateShifts(input: { name: string; start: string; end: string }[]): { error: string } | { shifts: ReportShift[] } {
  const shifts = input
    .map((shift) => ({ name: shift.name.trim().replace(/\s+/g, " "), start: shift.start.trim(), end: shift.end.trim() }))
    .filter((shift) => shift.name || shift.start || shift.end);
  if (shifts.length > maxShifts) return { error: `Tối đa ${maxShifts} ca.` };
  for (const shift of shifts) {
    if (!shift.name || shift.name.length > 40) return { error: "Mỗi ca cần tên từ 1 đến 40 ký tự." };
    if (!timePattern.test(shift.start) || !timePattern.test(shift.end)) return { error: `Ca "${shift.name}": giờ không hợp lệ.` };
    if (shift.start === shift.end) return { error: `Ca "${shift.name}": giờ kết thúc phải khác giờ bắt đầu.` };
  }
  const names = new Set(shifts.map((shift) => shift.name.toLocaleLowerCase("vi-VN")));
  if (names.size !== shifts.length) return { error: "Tên các ca không được trùng nhau." };
  for (let first = 0; first < shifts.length; first += 1) {
    for (let second = first + 1; second < shifts.length; second += 1) {
      const overlap = ranges(shifts[first]).some(([a, b]) => ranges(shifts[second]).some(([c, d]) => a < d && c < b));
      if (overlap) return { error: `Ca "${shifts[first].name}" và ca "${shifts[second].name}" bị trùng giờ.` };
    }
  }
  return { shifts };
}

const dayFormat = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const clockFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Ho_Chi_Minh" });

/** The requested day (YYYY-MM-DD, not in the future), or today; with its bounds as instants. */
export function reportDay(requested: unknown, now: Date) {
  const today = dayFormat.format(now);
  const valid = typeof requested === "string" && /^\d{4}-\d{2}-\d{2}$/.test(requested)
    && !Number.isNaN(Date.parse(`${requested}T00:00:00+07:00`)) && requested <= today
    && new Date(`${requested}T00:00:00Z`).toISOString().slice(0, 10) === requested;
  const day = valid ? requested : today;
  const start = new Date(`${day}T00:00:00+07:00`);
  const end = new Date(start.getTime() + 86_400_000);
  const shift = (days: number) => dayFormat.format(new Date(start.getTime() + days * 86_400_000 + 12 * 3_600_000));
  return { day, today, start: start.toISOString(), end: end.toISOString(), previous: shift(-1), next: day < today ? shift(1) : null };
}

/** Minutes since midnight, Vietnam time. */
export function vietnamMinutes(iso: string) {
  return toMinutes(clockFormat.format(new Date(iso)));
}

/** Index of the shift holding these minutes, or -1 (outside every shift). */
export function shiftIndex(shifts: ReportShift[], minutes: number) {
  return shifts.findIndex((shift) => ranges(shift).some(([start, end]) => minutes >= start && minutes < end));
}

type MoneyLine = { orders: number; amount: number };
type MethodLine = MoneyLine & { key: string; label: string; group: PaymentGroup };
const line = (): MoneyLine => ({ orders: 0, amount: 0 });
const add = (target: MoneyLine, amount: number) => { target.orders += 1; target.amount += amount; };

export function buildDayReport({ paid, placed, items, shifts }: { paid: ReportOrder[]; placed: PlacedOrder[]; items: ReportItem[]; shifts: ReportShift[] }) {
  const counted = paid.filter((order) => !cancelled.has(order.status));
  const total = line();
  const groups: Record<PaymentGroup, MoneyLine> = { cash: line(), transfer: line(), unknown: line() };
  const methods = new Map<string, MoneyLine>(paymentMethods.map((method) => [method.key, line()]));
  const fulfillment = new Map<string, MoneyLine>();
  const shiftLines = shifts.map((shift) => ({ ...shift, ...line(), cash: 0, transfer: 0, unknown: 0 }));
  const outside = { name: "Ngoài các ca", start: "", end: "", ...line(), cash: 0, transfer: 0, unknown: 0 };
  const hours = Array.from({ length: 24 }, line);
  let discount = 0;
  let deliveryFees = 0;

  for (const order of counted) {
    const amount = Number(order.total_vnd);
    const key = paymentKey(order);
    const group = paymentGroup(key);
    add(total, amount);
    add(groups[group], amount);
    if (!methods.has(key)) methods.set(key, line());
    add(methods.get(key)!, amount);
    if (!fulfillment.has(order.fulfillment)) fulfillment.set(order.fulfillment, line());
    add(fulfillment.get(order.fulfillment)!, amount);
    const minutes = vietnamMinutes(order.payment_confirmed_at);
    add(hours[Math.floor(minutes / 60)], amount);
    const index = shiftIndex(shifts, minutes);
    const target = index >= 0 ? shiftLines[index] : outside;
    add(target, amount);
    target[group] += amount;
    discount += Number(order.discount_vnd);
    deliveryFees += Number(order.delivery_fee_vnd);
  }

  const countedIds = new Set(counted.map((order) => order.id));
  const dishes = new Map<string, MoneyLine & { quantity: number }>();
  for (const item of items) {
    if (!countedIds.has(item.order_id)) continue;
    const name = item.product_name_snapshot.trim() || "Món không tên";
    const entry = dishes.get(name) ?? { orders: 0, amount: 0, quantity: 0 };
    entry.orders += 1;
    entry.quantity += Number(item.quantity);
    entry.amount += Number(item.quantity) * Number(item.unit_price_snapshot_vnd);
    dishes.set(name, entry);
  }

  const placedCancelled = placed.filter((order) => cancelled.has(order.status));
  const placedOpen = placed.filter((order) => !cancelled.has(order.status) && order.payment_status !== "paid");
  return {
    total,
    average: total.orders ? Math.round(total.amount / total.orders) : 0,
    discount,
    deliveryFees,
    groups,
    methods: [
      ...paymentMethods.map((method): MethodLine => ({ key: method.key, label: method.label, group: method.group, ...methods.get(method.key)! })),
      // A payment method added later without a label here still counts, as "not recorded".
      ...[...methods.entries()].filter(([key]) => !paymentMethods.some((method) => method.key === key))
        .map(([key, value]): MethodLine => ({ key, label: key, group: "unknown", ...value })),
    ],
    fulfillment: [...fulfillment.entries()].map(([key, value]) => ({ key, label: fulfillmentLabels[key] ?? key, ...value }))
      .sort((a, b) => b.amount - a.amount),
    shifts: outside.orders ? [...shiftLines, outside] : shiftLines,
    hours,
    dishes: [...dishes.entries()].map(([name, value]) => ({ name, ...value })).sort((a, b) => b.amount - a.amount || b.quantity - a.quantity),
    placed: {
      total: placed.length,
      completed: placed.filter((order) => order.status === "completed").length,
      cancelled: placedCancelled.length,
      cancelledAmount: placedCancelled.reduce((sum, order) => sum + Number(order.total_vnd), 0),
      unpaid: placedOpen.length,
      unpaidAmount: placedOpen.reduce((sum, order) => sum + Number(order.total_vnd), 0),
    },
    orders: [...counted].sort((a, b) => a.payment_confirmed_at.localeCompare(b.payment_confirmed_at)),
  };
}

/** "VIP 2" → "Bàn VIP 2"; a table already named "Bàn 1" stays as it is. */
export function tableLabel(name: string) {
  return /^bàn(\s|$)/iu.test(name.normalize("NFC")) ? name : `Bàn ${name}`;
}
