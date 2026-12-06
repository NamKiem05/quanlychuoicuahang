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

const dayMs = 86_400_000;
/** The Vietnam calendar day (YYYY-MM-DD) of an instant (UTC+7, no daylight saving). */
const vietnamDay = (at: Date) => new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);
export const maxRangeDays = 92;

/**
 * Days of the shift history filter (Vietnam time): the last 7 days by default, never after today,
 * swapped when reversed and cut to maxRangeDays. start/end bound closed_at: [start, end).
 */
export function shiftRange(from: unknown, to: unknown, now: Date) {
  const today = vietnamDay(now);
  let last = isDay(to) && to <= today ? to : today;
  let first = isDay(from) && from <= today ? from : addDays(last, -6);
  if (first > last) [first, last] = [last, first];
  if (Date.parse(last) - Date.parse(first) >= maxRangeDays * dayMs) first = addDays(last, -(maxRangeDays - 1));
  return {
    from: first, to: last, today,
    start: new Date(`${first}T00:00:00+07:00`).toISOString(),
    end: new Date(Date.parse(`${last}T00:00:00+07:00`) + dayMs).toISOString(),
  };
}

export type ClosedShiftFigures = { user_id: string | null; expected_cash_vnd: number | null; counted_cash_vnd: number | null; cash_collected_vnd: number | null; transfer_collected_vnd: number | null };
export type PersonTotals = { userId: string | null; shifts: number; cash: number; transfer: number; short: number; over: number };

/** Closed shifts added up per member: number of shifts, money collected, cash short and over. Most short first. */
export function totalsByPerson(shifts: readonly ClosedShiftFigures[]): PersonTotals[] {
  const people = new Map<string | null, PersonTotals>();
  for (const shift of shifts) {
    const row = people.get(shift.user_id) ?? { userId: shift.user_id, shifts: 0, cash: 0, transfer: 0, short: 0, over: 0 };
    row.shifts += 1;
    row.cash += Number(shift.cash_collected_vnd ?? 0);
    row.transfer += Number(shift.transfer_collected_vnd ?? 0);
    const difference = cashDifference(Number(shift.expected_cash_vnd ?? 0), Number(shift.counted_cash_vnd ?? 0));
    if (difference.kind === "short") row.short += difference.amount;
    if (difference.kind === "over") row.over += difference.amount;
    people.set(shift.user_id, row);
  }
  return [...people.values()].sort((a, b) => b.short - a.short || b.shifts - a.shifts);
}
