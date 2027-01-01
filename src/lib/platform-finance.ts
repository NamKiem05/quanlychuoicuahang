/**
 * GrowDesk's own finance (/admin/finance, migration 202701010004). The database computes every total;
 * this module reads the request, names things and derives the result:
 *   profit = plan revenue - operating expenses, margin = profit / revenue.
 * Money is counted on the day it moved (cash basis). It never includes the stores' sales.
 */
import { addDays, isRealDay, marginPercent, parseMoney, vietnamDay, type Period } from "./finance.ts";

export const platformExpenseCategories = {
  servers: "Máy chủ, tên miền",
  messaging: "SMS, email",
  payroll: "Lương, cộng tác viên",
  marketing: "Quảng cáo",
  payment_fees: "Phí thanh toán",
  software: "Phần mềm",
  office: "Văn phòng",
  tax: "Thuế, phí nhà nước",
  customer_refund: "Hoàn tiền gói cho khách",
  other: "Chi phí khác",
} as const;
export type PlatformExpenseCategory = keyof typeof platformExpenseCategories;

export function isPlatformExpenseCategory(value: unknown): value is PlatformExpenseCategory {
  return typeof value === "string" && Object.hasOwn(platformExpenseCategories, value);
}
export const expenseCategoryLabel = (value: string) => isPlatformExpenseCategory(value) ? platformExpenseCategories[value] : value;

/** Private Storage bucket of receipts: "<uuid>.<ext>". */
export const platformReceiptBucket = "platform-finance-receipts";
export const platformPeriodPresets = ["this_month", "last_month", "30d", "this_year"] as const;

const numberOf = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const rowsOf = (value: unknown) => (Array.isArray(value) ? value : []) as Record<string, unknown>[];

export type PlatformSummary = {
  revenue: number; payments: number; expenses: number; expenseCount: number; profit: number; margin: number | null;
  plans: { code: string; name: string; amount: number; count: number }[];
  categories: { category: string; amount: number }[];
  /** Money sent back that was never counted as revenue: shown, not subtracted. */
  outsideRefunds: { amount: number; count: number };
};

export function parsePlatformSummary(value: unknown): PlatformSummary {
  const raw = (value ?? {}) as Record<string, unknown>;
  const refunds = (raw.outside_refunds ?? {}) as Record<string, unknown>;
  const revenue = numberOf(raw.revenue), expenses = numberOf(raw.expenses);
  return {
    revenue, expenses, payments: numberOf(raw.payments), expenseCount: numberOf(raw.expense_count),
    profit: revenue - expenses, margin: marginPercent(revenue - expenses, revenue),
    plans: rowsOf(raw.plans).map((row) => ({ code: String(row.plan), name: String(row.name ?? row.plan), amount: numberOf(row.amount), count: numberOf(row.count) })),
    categories: rowsOf(raw.categories).map((row) => ({ category: String(row.category), amount: numberOf(row.amount) })),
    outsideRefunds: { amount: numberOf(refunds.amount), count: numberOf(refunds.count) },
  };
}

export type PlatformMonth = { month: string; payments: number; revenue: number; expenses: number; profit: number };
export function parsePlatformMonths(value: unknown): PlatformMonth[] {
  return rowsOf(value).map((row) => {
    const revenue = numberOf(row.revenue), expenses = numberOf(row.expenses);
    return { month: String(row.month), payments: numberOf(row.payments), revenue, expenses, profit: revenue - expenses };
  });
}

export type RecurringExpense = { id: string; title: string; category: string; amount_vnd: number; day_of_month: number; note: string; due: string[] };

/** The twelve months ending with the month of the period, for the chart. */
export function chartRange(period: Pick<Period, "to">) {
  const [year, month] = period.to.split("-").map(Number);
  const from = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10);
  return { from: from < "2020-01-01" ? "2020-01-01" : from, to: period.to };
}

/** "01/2027" of a month given as any day in it. */
export const monthName = (day: string) => `${day.slice(5, 7)}/${day.slice(0, 4)}`;

function usualDay(month: string, dayOfMonth: number) {
  const [year, number] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return addDays(`${month.slice(0, 7)}-01`, Math.min(dayOfMonth, last) - 1);
}

/** The usual day of a monthly item in a month (the 31st becomes the last day), never after today. */
export function dueDay(month: string, dayOfMonth: number, today: string) {
  const day = usualDay(month, dayOfMonth);
  return day > today ? today : day;
}

/** Whether that day has come: an item that is not due yet does not make the profit look too high. */
export const isDue = (month: string, dayOfMonth: number, today: string) => usualDay(month, dayOfMonth) <= today;

export type PlatformExpenseForm = { title: string; amount: number; category: PlatformExpenseCategory; spentOn: string; note: string };

/** Checks a typed expense; the database checks the same rules again. */
export function validatePlatformExpense(input: { title?: unknown; amount?: unknown; category?: unknown; spentOn?: unknown; note?: unknown }, now: Date):
  { expense: PlatformExpenseForm } | { error: string } {
  const title = String(input.title ?? "").trim().replace(/\s+/g, " ");
  if (title.length < 2 || title.length > 120) return { error: "Tên khoản chi cần từ 2 đến 120 ký tự." };
  const amount = parseMoney(input.amount);
  if (amount === null || amount < 1) return { error: "Số tiền chưa hợp lệ. Hãy nhập số đồng, ví dụ 350.000." };
  if (!isPlatformExpenseCategory(input.category)) return { error: "Hãy chọn danh mục." };
  const spentOn = String(input.spentOn ?? "");
  if (!isRealDay(spentOn) || spentOn < "2020-01-01") return { error: "Ngày chi chưa hợp lệ." };
  if (spentOn > vietnamDay(now)) return { error: "Ngày chi không được sau hôm nay. Chỉ ghi khoản đã chi." };
  const note = String(input.note ?? "").trim();
  if (note.length > 500) return { error: "Ghi chú tối đa 500 ký tự." };
  return { expense: { title, amount, category: input.category, spentOn, note } };
}
