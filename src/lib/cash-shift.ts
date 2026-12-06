/**
 * Cash shifts of a food store (/dashboard/cash-shift, decided 2026-12-06). The database decides and
 * stores the money (store_cash_shifts, migration 202612060006); these helpers only read what a member
 * types and describe a difference.
 * No imports, so the unit tests load this file directly.
 */

export const maxOpeningCash = 1_000_000_000;
export const maxCountedCash = 10_000_000_000;
/** Cash spent during a shift (202612060007). */
export const maxSpentCash = 1_000_000_000;

/** Cash that should be in the drawer: float + cash collected - cash spent. */
export function expectedCash(opening: number, collected: number, spent: number) {
  return opening + collected - spent;
}

/**
 * An amount of đồng typed by a member: digits with optional dot, comma or space thousand separators
 * ("500.000", "500,000", "500 000", "500000"). Null when empty, not a whole amount, or above `max`.
 */
export function parseMoney(input: unknown, max: number): number | null {
  if (typeof input !== "string") return null;
  const text = input.trim().replace(/\s*(đ|vnd|vnđ)$/i, "");
  if (!/^\d{1,3}([.,\s]?\d{3})*$/.test(text)) return null;
  const amount = Number(text.replace(/[.,\s]/g, ""));
  return Number.isSafeInteger(amount) && amount <= max ? amount : null;
}

export type CashDifference = { kind: "match" | "over" | "short"; amount: number };

/** Counted against expected cash: match, over (more in the drawer) or short (missing money). */
export function cashDifference(expected: number, counted: number): CashDifference {
  const delta = counted - expected;
  return { kind: delta === 0 ? "match" : delta > 0 ? "over" : "short", amount: Math.abs(delta) };
}

/** "2 giờ 15 phút", "45 phút", "dưới 1 phút". */
export function shiftDuration(fromIso: string, toIso: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(toIso) - Date.parse(fromIso)) / 60_000));
  if (minutes < 1) return "dưới 1 phút";
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} giờ${minutes % 60 ? ` ${minutes % 60} phút` : ""}` : `${minutes} phút`;
}

/** Vietnamese banknotes counted in the drawer, largest first (the 500₫ note is no longer in use). */
export const banknotes = [500_000, 200_000, 100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000] as const;
export const maxNotesPerValue = 100_000;

/** Number of notes typed for one value: a whole number from 0, empty meaning 0; null when invalid. */
export function parseNoteCount(input: string): number | null {
  const text = input.trim();
  if (text === "") return 0;
  if (!/^\d{1,6}$/.test(text)) return null;
  const count = Number(text);
  return count <= maxNotesPerValue ? count : null;
}

/** Total of a count by banknote (value -> number of notes); null when a count is invalid. */
export function banknoteTotal(counts: Readonly<Record<number, string>>): number | null {
  let total = 0;
  for (const value of banknotes) {
    const count = parseNoteCount(counts[value] ?? "");
    if (count === null) return null;
    total += value * count;
  }
  return total;
}

/** Short amount for a chart centre: "18,75 tr", "1,2 tỷ", "850k", "0₫". */
export function compactMoney(amount: number) {
  const format = (value: number, digits: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: digits });
  if (amount >= 1_000_000_000) return `${format(amount / 1_000_000_000, 2)} tỷ`;
  if (amount >= 1_000_000) return `${format(amount / 1_000_000, 2)} tr`;
  if (amount >= 1_000) return `${format(amount / 1_000, 0)}k`;
  return `${amount}₫`;
}

/** Change against the previous shift, in whole percent; null when there is nothing to compare with. */
export function percentChange(current: number, previous: number | null | undefined) {
  if (previous === null || previous === undefined || previous <= 0) return null;
  return Math.round((current - previous) * 100 / previous);
}

/** Order boards a staff member reaches only with an open shift; the shift page sends them back here. */
export const shiftGatedPages = { "/dashboard/online-orders": "Đơn hàng Online", "/dashboard/table-orders": "Đơn tại bàn" } as const;
export type ShiftGatedPage = keyof typeof shiftGatedPages;

export function isShiftGatedPage(path: string | undefined): path is ShiftGatedPage {
  return path !== undefined && Object.hasOwn(shiftGatedPages, path);
}
