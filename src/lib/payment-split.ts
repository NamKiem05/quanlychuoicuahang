/**
 * Cash vs bank transfer card of the dashboard, from get_merchant_payment_split (202612250002).
 * Shares are of the money received; they are rounded so the shown percentages add up to 100.
 * Pure functions: no database or framework import, so the node test runner loads this file directly.
 */

export type PaymentSplitLine = { orders: number; amount: number };
export type PaymentSplit = { days: number; cash: PaymentSplitLine; transfer: PaymentSplitLine; unknown: PaymentSplitLine };
export type PaymentSplitKey = "transfer" | "cash" | "unknown";

export const paymentSplitLabels: Record<PaymentSplitKey, string> = {
  transfer: "Chuyển khoản",
  cash: "Tiền mặt",
  unknown: "Chưa ghi cách trả",
};

/** Whole percentages of `amounts` that add up to 100 (largest remainder); all zero when nothing was paid. */
export function sharePercents(amounts: number[]) {
  const total = amounts.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return amounts.map(() => 0);
  const exact = amounts.map((value) => (value / total) * 100);
  const shares = exact.map(Math.floor);
  const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest);
  for (let left = 100 - shares.reduce((sum, value) => sum + value, 0), i = 0; left > 0; left--, i++) shares[order[i].index]++;
  return shares;
}

/** Segments in display order; "unknown" only when some table bills have no recorded method. */
export function paymentSplitSegments(split: PaymentSplit) {
  const keys: PaymentSplitKey[] = split.unknown.amount > 0 ? ["transfer", "cash", "unknown"] : ["transfer", "cash"];
  const lines = keys.map((key) => ({ key, label: paymentSplitLabels[key], orders: Number(split[key].orders), amount: Number(split[key].amount) }));
  const percents = sharePercents(lines.map((line) => line.amount));
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  return { total, orders: lines.reduce((sum, line) => sum + line.orders, 0), segments: lines.map((line, index) => ({ ...line, percent: percents[index] })) };
}
