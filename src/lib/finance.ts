/**
 * Profit management of a store (/dashboard/finance/*, migration 202612230001). The database holds the
 * ledger and computes every total (finance_summary, finance_dishes, finance_expenses); this module only
 * reads the request (period, filters, money typed by the owner), names things and derives the ratios
 * shown from those totals.
 *
 * Formulas (all amounts in VND, integers):
 *   revenue      = dish prices - store-funded discounts - refunds + delivery fees (recognised orders)
 *   gross profit = revenue - cost of goods sold (unit costs copied when each order was recognised)
 *   net profit   = gross profit - operating expenses dated in the period (estimate)
 *   margin       = profit / revenue, as a percentage; none when there is no revenue
 *
 * Imports only csvCell from customers.ts (no imports itself), so unit tests load this file directly.
 */
import { csvCell } from "./customers.ts";

export const expenseCategories = {
  ingredients: "Nguyên liệu",
  payroll: "Lương nhân viên",
  rent: "Tiền thuê mặt bằng",
  utilities: "Điện, nước",
  internet: "Internet",
  packaging: "Bao bì và dụng cụ",
  marketing: "Marketing",
  delivery: "Phí vận chuyển",
  payment_fees: "Phí thanh toán",
  other: "Chi phí khác",
} as const;
export type ExpenseCategory = keyof typeof expenseCategories;

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return typeof value === "string" && Object.hasOwn(expenseCategories, value);
}

export const periodPresets = {
  today: "Hôm nay",
  yesterday: "Hôm qua",
  "7d": "7 ngày gần nhất",
  "30d": "30 ngày gần nhất",
  this_month: "Tháng này",
  last_month: "Tháng trước",
  this_year: "Năm nay",
  "12m": "12 tháng qua",
  custom: "Tùy chỉnh",
} as const;
export type PeriodPreset = keyof typeof periodPresets;

/** Longest period a report covers (the database refuses more). */
export const maxPeriodDays = 366;

export type Period = { preset: PeriodPreset; from: string; to: string; days: number; today: string };

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

/** The Vietnam calendar day (YYYY-MM-DD) of a moment. */
export function vietnamDay(at: Date) {
  return new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

function addDays(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function isRealDay(value: unknown): value is string {
  if (typeof value !== "string" || !dayPattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * The period of a report from the query string: a preset, or from/to for "custom". Anything invalid
 * falls back to the fallback preset (the last 30 days unless given); a custom end after today becomes today and a range longer than
 * maxPeriodDays is shortened from its start.
 */
export function readPeriod(query: { period?: unknown; from?: unknown; to?: unknown }, now: Date, fallback: Exclude<PeriodPreset, "custom"> = "30d"): Period {
  const today = vietnamDay(now);
  const preset = typeof query.period === "string" && Object.hasOwn(periodPresets, query.period)
    ? query.period as PeriodPreset : fallback;
  const month = today.slice(0, 7);
  let from: string;
  let to = today;
  switch (preset) {
    case "today": from = today; break;
    case "yesterday": from = to = addDays(today, -1); break;
    case "7d": from = addDays(today, -6); break;
    case "this_month": from = `${month}-01`; break;
    case "last_month": {
      to = addDays(`${month}-01`, -1);
      from = `${to.slice(0, 7)}-01`;
      break;
    }
    case "12m": { // This month and the 11 before it, so every month but the current one is whole.
      const start = new Date(`${month}-01T00:00:00Z`);
      start.setUTCMonth(start.getUTCMonth() - 11);
      from = start.toISOString().slice(0, 10);
      break;
    }
    case "this_year": from = `${today.slice(0, 4)}-01-01`; break;
    case "custom": {
      if (!isRealDay(query.from) || !isRealDay(query.to) || query.from > query.to) return readPeriod({ period: fallback }, now);
      to = query.to > today ? today : query.to;
      from = query.from > to ? to : query.from;
      if (daysBetween(from, to) > maxPeriodDays) from = addDays(to, -(maxPeriodDays - 1));
      break;
    }
    default: from = addDays(today, -29);
  }
  return { preset, from, to, days: daysBetween(from, to), today };
}

/** The same number of days just before a period, for "so với kỳ trước". */
export function previousPeriod(period: Pick<Period, "from" | "days">) {
  return { from: addDays(period.from, -period.days), to: addDays(period.from, -1) };
}

/** Query string of a period, to keep it when moving between the finance pages. */
export function periodQuery(period: Pick<Period, "preset" | "from" | "to">) {
  const params = new URLSearchParams({ period: period.preset });
  if (period.preset === "custom") { params.set("from", period.from); params.set("to", period.to); }
  return params.toString();
}

const shortDay = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

/** "01/12/2026 – 23/12/2026", or one day. */
export function periodLabel(period: Pick<Period, "from" | "to">) {
  const from = shortDay.format(new Date(`${period.from}T00:00:00Z`));
  if (period.from === period.to) return from;
  return `${from} – ${shortDay.format(new Date(`${period.to}T00:00:00Z`))}`;
}

/**
 * Money typed by the owner: "45.000", "45,000", "45000đ", "45 000" → 45000. Null when it is empty,
 * has no digit, is not a whole number of đồng or is above max.
 */
export function parseMoney(input: unknown, max = 100_000_000_000): number | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const text = String(input).trim().replace(/\s*(đ|vnd|vnđ|₫)$/iu, "").replace(/[\s.,]/g, "");
  if (!/^\d{1,13}$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value <= max ? value : null;
}

/** "45.000" for an input field. */
export function formatMoneyInput(value: number | null | undefined) {
  return value === null || value === undefined || !Number.isFinite(value) ? "" : Math.round(value).toLocaleString("vi-VN");
}

/** "45.000 đ", "-12.000 đ". */
export function formatVnd(value: number) {
  // `|| 0` turns -0 (a negated zero, e.g. "-figures.cost" when there is no cost) into 0, so it never shows as "-0 đ".
  return `${(Math.round(value) || 0).toLocaleString("vi-VN")} đ`;
}

/** Profit as a share of revenue, rounded to 2 decimals; null without revenue. */
export function marginPercent(profit: number, revenue: number) {
  if (!(revenue > 0)) return null;
  return Math.round(profit * 10_000 / revenue) / 100;
}

/**
 * Change from the previous period as a share of it (0.25 = +25%); null when the previous figure is 0.
 * Divides by its absolute value, so a smaller loss counts as an increase.
 */
export function changeRatio(value: number, previous: number) {
  return previous === 0 ? null : (value - previous) / Math.abs(previous);
}

/** "51,11%" or "—". */
export function formatPercent(value: number | null) {
  return value === null ? "—" : `${value.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
}

export type SummaryTotals = {
  orders: number; quantity: number; gross: number; discount: number; refund: number; delivery: number;
  sponsored: number; revenue: number; cost: number; uncosted: number;
};
export type SummaryPoint = { date: string; orders: number; revenue: number; cost: number; expenses: number };
export type FinanceSummary = {
  bucket: "day" | "month";
  totals: SummaryTotals;
  expenses: number;
  expense_count: number;
  categories: { category: string; amount: number }[];
  series: SummaryPoint[];
};

const numberOf = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

/** The finance_summary() answer with every amount as a number (the database sends bigint as text or number). */
export function parseSummary(value: unknown): FinanceSummary {
  const raw = (value ?? {}) as Record<string, unknown>;
  const totals = (raw.totals ?? {}) as Record<string, unknown>;
  const keys = ["orders", "quantity", "gross", "discount", "refund", "delivery", "sponsored", "revenue", "cost", "uncosted"] as const;
  return {
    bucket: raw.bucket === "month" ? "month" : "day",
    totals: Object.fromEntries(keys.map((key) => [key, numberOf(totals[key])])) as SummaryTotals,
    expenses: numberOf(raw.expenses),
    expense_count: numberOf(raw.expense_count),
    categories: (Array.isArray(raw.categories) ? raw.categories : []).map((row: Record<string, unknown>) => ({
      category: String(row.category ?? "other"), amount: numberOf(row.amount),
    })),
    series: (Array.isArray(raw.series) ? raw.series : []).map((row: Record<string, unknown>) => ({
      date: String(row.date ?? ""), orders: numberOf(row.orders), revenue: numberOf(row.revenue),
      cost: numberOf(row.cost), expenses: numberOf(row.expenses),
    })),
  };
}

/** The figures of the overview, from the totals of the database. */
export function profitFigures(summary: Pick<FinanceSummary, "totals" | "expenses">) {
  const { revenue, cost, orders } = summary.totals;
  const grossProfit = revenue - cost;
  const netProfit = grossProfit - summary.expenses;
  return {
    revenue, cost, expenses: summary.expenses, grossProfit, netProfit, orders,
    grossMargin: marginPercent(grossProfit, revenue),
    netMargin: marginPercent(netProfit, revenue),
    averageOrder: orders > 0 ? Math.round(revenue / orders) : 0,
  };
}

/** Each point with its gross and net profit, for the charts and the report rows. */
export function seriesWithProfit(series: readonly SummaryPoint[]) {
  return series.map((point) => ({ ...point, grossProfit: point.revenue - point.cost, netProfit: point.revenue - point.cost - point.expenses }));
}

export type StatementLine = {
  key: string; label: string;
  /** item: a part; group: a cost that is subtracted; total: a result; final: the bottom line. */
  kind: "item" | "group" | "total" | "final";
  /** Signed: amounts taken away are negative. previous is null when that period could not be read. */
  value: number; previous: number | null;
  /** Which direction helps the store, for the colour of the change. */
  good: "up" | "none";
};

/**
 * The income statement of a period beside the previous one, from revenue down to net profit. Parts that
 * are 0 in both periods are left out; the results always show.
 */
export function statementLines(summary: FinanceSummary, previous: FinanceSummary | null): StatementLine[] {
  const now = profitFigures(summary);
  const before = previous ? profitFigures(previous) : null;
  const line = (key: string, label: string, kind: StatementLine["kind"], value: number, prior: number | undefined, good: StatementLine["good"] = "none"): StatementLine =>
    ({ key, label, kind, value: value || 0, previous: previous ? (prior ?? 0) || 0 : null, good });
  const amountOf = (source: FinanceSummary | null, category: string) => source?.categories.find((row) => row.category === category)?.amount ?? 0;
  const categories = [...new Set([...summary.categories, ...(previous?.categories ?? [])].map((row) => row.category))]
    .map((category) => line(`expense-${category}`, isExpenseCategory(category) ? expenseCategories[category] : category, "item",
      -amountOf(summary, category), -amountOf(previous, category)))
    .sort((a, b) => a.value - b.value);
  const shown = (parts: StatementLine[]) => parts.filter((part) => part.value !== 0 || Boolean(part.previous));
  const { totals } = summary;
  const prior = previous?.totals;
  return [
    ...shown([
      line("gross", "Tiền món đã bán", "item", totals.gross, prior?.gross),
      line("discount", "Giảm giá quán chịu", "item", -totals.discount, -(prior?.discount ?? 0)),
      line("refund", "Hoàn tiền cho khách", "item", -totals.refund, -(prior?.refund ?? 0)),
      line("delivery", "Phí giao khách trả", "item", totals.delivery, prior?.delivery),
    ]),
    line("revenue", "Doanh thu ghi nhận", "total", now.revenue, before?.revenue, "up"),
    line("cost", "Giá vốn hàng bán", "group", -now.cost, -(before?.cost ?? 0)),
    line("gross-profit", "Lợi nhuận gộp", "total", now.grossProfit, before?.grossProfit, "up"),
    line("expenses", "Chi phí vận hành", "group", -now.expenses, -(before?.expenses ?? 0)),
    ...shown(categories),
    line("net-profit", "Lợi nhuận ròng ước tính", "final", now.netProfit, before?.netProfit, "up"),
  ];
}

export const dishSorts = {
  profit_desc: "Lợi nhuận cao nhất",
  profit_asc: "Lợi nhuận thấp nhất",
  quantity_desc: "Bán chạy nhất",
  margin_desc: "Biên lợi nhuận cao nhất",
  revenue_desc: "Doanh thu cao nhất",
} as const;
export type DishSort = keyof typeof dishSorts;
export function readDishSort(value: unknown): DishSort {
  return typeof value === "string" && Object.hasOwn(dishSorts, value) ? value as DishSort : "profit_desc";
}

export type DishRow = { product_id: string | null; name: string; quantity: number; revenue: number; cost: number; profit: number; margin: number | null; uncosted: number };
export function parseDishes(value: unknown): { total: number; rows: DishRow[] } {
  const raw = (value ?? {}) as { total?: unknown; rows?: unknown };
  return {
    total: numberOf(raw.total),
    rows: (Array.isArray(raw.rows) ? raw.rows : []).map((row: Record<string, unknown>) => ({
      product_id: typeof row.product_id === "string" ? row.product_id : null,
      name: String(row.name ?? "Món"),
      quantity: numberOf(row.quantity), revenue: numberOf(row.revenue), cost: numberOf(row.cost), profit: numberOf(row.profit),
      margin: row.margin === null || row.margin === undefined ? null : numberOf(row.margin),
      uncosted: numberOf(row.uncosted),
    })),
  };
}

/** One line of a dish cost table: what the dish brings in per unit at its current price. */
export function dishUnitMargin(price: number, salePrice: number | null, cost: number | null) {
  const selling = salePrice !== null && salePrice > 0 && salePrice < price ? salePrice : price;
  if (cost === null) return { selling, profit: null, margin: null };
  const profit = selling - cost;
  return { selling, profit, margin: marginPercent(profit, selling) };
}

export type ExpenseForm = { title: string; amount: number; category: ExpenseCategory; spentOn: string; note: string };

/** Checks an expense typed by the owner; the database checks the same rules again. */
export function validateExpense(input: { title?: unknown; amount?: unknown; category?: unknown; spentOn?: unknown; note?: unknown }, now: Date):
  { expense: ExpenseForm } | { error: string } {
  const title = String(input.title ?? "").trim().replace(/\s+/g, " ");
  if (title.length < 2 || title.length > 120) return { error: "Tên khoản chi cần từ 2 đến 120 ký tự." };
  const amount = parseMoney(input.amount);
  if (amount === null || amount < 1) return { error: "Số tiền chưa hợp lệ. Hãy nhập số đồng, ví dụ 350.000." };
  if (!isExpenseCategory(input.category)) return { error: "Hãy chọn danh mục chi phí." };
  const spentOn = String(input.spentOn ?? "");
  const latest = addDays(vietnamDay(now), 31);
  if (!isRealDay(spentOn) || spentOn < "2020-01-01" || spentOn > latest) return { error: "Ngày phát sinh chưa hợp lệ." };
  const note = String(input.note ?? "").trim();
  if (note.length > 500) return { error: "Ghi chú tối đa 500 ký tự." };
  return { expense: { title, amount, category: input.category, spentOn, note } };
}

/** CSV text (Excel opens UTF-8 with the BOM). Numbers stay numbers, so a loss keeps its minus sign. */
type CsvValue = string | number | null;
export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<CsvValue>>) {
  const line = (row: ReadonlyArray<CsvValue>) =>
    row.map((value) => typeof value === "number" ? String(value) : csvCell(value ?? "")).join(",");
  return `\uFEFF${[line(header), ...rows.map(line)].join("\r\n")}\r\n`;
}

/** Private Storage bucket of receipt images: "<store id>/<uuid>.<ext>" (owner of the store only). */
export const financeReceiptBucket = "store-finance-receipts";
export const receiptTypes: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
