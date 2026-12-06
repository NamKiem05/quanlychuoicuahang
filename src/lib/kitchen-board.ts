/**
 * Pure helpers of the kitchen screen (/dashboard/kitchen): how long a ticket has waited and the
 * total of each dish still to cook. No imports, so the unit tests load this file directly.
 */

/** Minutes after which a ticket is shown as late, then overdue. */
export const KITCHEN_LATE_MINUTES = 15;
export const KITCHEN_OVERDUE_MINUTES = 25;

export type KitchenWaitLevel = "fresh" | "late" | "overdue";

/** Whole minutes since the order was placed (never negative, e.g. with a clock slightly ahead). */
export function minutesWaited(createdAt: string, now: number) {
  const placed = new Date(createdAt).getTime();
  if (!Number.isFinite(placed)) return 0;
  return Math.max(0, Math.floor((now - placed) / 60_000));
}

export function kitchenWaitLevel(minutes: number): KitchenWaitLevel {
  if (minutes >= KITCHEN_OVERDUE_MINUTES) return "overdue";
  if (minutes >= KITCHEN_LATE_MINUTES) return "late";
  return "fresh";
}

export function waitedLabel(minutes: number) {
  if (minutes < 1) return "vừa đặt";
  if (minutes < 60) return `${minutes} phút`;
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
}

/**
 * Adds up the portions of each dish across the tickets. The key is the whole name snapshot, so the
 * same dish with other options (size, topping) is counted apart, as the cook makes it apart.
 * Most portions first, then by name.
 */
export function summarizeKitchenItems(items: { product_name_snapshot: string; quantity: number }[]) {
  const totals = new Map<string, number>();
  for (const item of items) {
    const name = item.product_name_snapshot.trim();
    const quantity = Number(item.quantity);
    if (!name || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    totals.set(name, (totals.get(name) ?? 0) + quantity);
  }
  return [...totals]
    .map(([snapshot, quantity]) => ({ snapshot, quantity }))
    .sort((a, b) => b.quantity - a.quantity || a.snapshot.localeCompare(b.snapshot, "vi"));
}
