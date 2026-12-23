import { expenseCategories, isExpenseCategory, parseDishes, periodLabel, profitFigures, seriesWithProfit, type FinanceSummary, type Period } from "@/lib/finance";
import type { SheetCell } from "@/lib/spreadsheet-xml";
import { financeFailure, loadSummary } from "../finance-data";
import type { getMerchantContext } from "../../data";

/** Most rows one export holds (dishes, expenses); the database caps the same. */
export const maxExportRows = 5000;

type Supabase = Awaited<ReturnType<typeof getMerchantContext>>["supabase"];
export type ReportTable = { name: string; header: string[]; rows: SheetCell[][]; total?: SheetCell[] };
type ExpenseRow = { title: string; amount_vnd: number; category: string; spent_on: string; note: string; created_by_name: string | null };

export const reportKinds = {
  summary: "Báo cáo lợi nhuận tổng hợp",
  daily: "Báo cáo doanh thu và lợi nhuận theo thời gian",
  expenses: "Báo cáo chi phí",
  dishes: "Báo cáo theo món (doanh thu, giá vốn, lợi nhuận)",
} as const;
export type ReportKind = keyof typeof reportKinds;
export function isReportKind(value: unknown): value is ReportKind {
  return typeof value === "string" && Object.hasOwn(reportKinds, value);
}

function summaryTable(storeName: string, period: Period, summary: FinanceSummary): ReportTable {
  const figures = profitFigures(summary);
  const { totals } = summary;
  return {
    name: "Tổng hợp", header: ["Chỉ số", "Giá trị"],
    rows: [
      ["Cửa hàng", storeName],
      ["Kỳ báo cáo", periodLabel(period)],
      ["Số đơn hợp lệ", totals.orders],
      ["Tiền món đã bán (VND)", totals.gross],
      ["Giảm giá quán chịu (VND)", -totals.discount],
      ["Hoàn tiền (VND)", -totals.refund],
      ["Phí giao khách trả (VND)", totals.delivery],
      ["Doanh thu ghi nhận (VND)", figures.revenue],
      ["Giá vốn hàng bán (VND)", -figures.cost],
      ["Lợi nhuận gộp (VND)", figures.grossProfit],
      ["Biên lợi nhuận gộp (%)", figures.grossMargin ?? ""],
      ["Chi phí vận hành (VND)", -figures.expenses],
      ["Lợi nhuận ròng ước tính (VND)", figures.netProfit],
      ["Biên lợi nhuận ròng (%)", figures.netMargin ?? ""],
      ["Phần món chưa có giá vốn", totals.uncosted],
      ["Giảm giá GrowDesk tài trợ, đã tính trong doanh thu (VND)", totals.sponsored],
      ["Ghi chú", "Doanh thu tính theo ngày đơn hoàn tất và đã thanh toán (giờ Việt Nam). Hoàn tiền tính vào ngày ghi nhận hoàn tiền."],
    ],
  };
}

function dailyTable(summary: FinanceSummary): ReportTable {
  const series = seriesWithProfit(summary.series);
  const sum = (key: "orders" | "revenue" | "cost" | "expenses" | "grossProfit" | "netProfit") => series.reduce((total, point) => total + point[key], 0);
  return {
    name: summary.bucket === "month" ? "Theo tháng" : "Theo ngày",
    header: [summary.bucket === "month" ? "Tháng" : "Ngày", "Số đơn", "Doanh thu (VND)", "Giá vốn (VND)", "Lợi nhuận gộp (VND)", "Chi phí vận hành (VND)", "Lợi nhuận ròng (VND)"],
    rows: series.map((point) => [summary.bucket === "month" ? point.date.slice(0, 7) : point.date, point.orders, point.revenue, point.cost, point.grossProfit, point.expenses, point.netProfit]),
    total: ["Tổng", sum("orders"), sum("revenue"), sum("cost"), sum("grossProfit"), sum("expenses"), sum("netProfit")],
  };
}

/** Everything the report page and its exports show for a period. */
export async function loadFinanceReport(supabase: Supabase, storeId: string, storeName: string, period: Period, kinds: readonly ReportKind[]) {
  const summaryResult = await loadSummary(supabase, storeId, period);
  if (summaryResult.status !== "ok") return { status: summaryResult.status } as const;
  const { summary } = summaryResult;
  const tables: Partial<Record<ReportKind, ReportTable>> = {};
  if (kinds.includes("summary")) tables.summary = summaryTable(storeName, period, summary);
  if (kinds.includes("daily")) tables.daily = dailyTable(summary);

  const [dishes, expenses] = await Promise.all([
    kinds.includes("dishes") ? supabase.rpc("finance_dishes", { p_store: storeId, p_from: period.from, p_to: period.to, p_sort: "revenue_desc", p_limit: maxExportRows, p_offset: 0 }) : null,
    kinds.includes("expenses") ? supabase.rpc("finance_expenses", { p_store: storeId, p_from: period.from, p_to: period.to, p_category: null, p_search: "", p_limit: maxExportRows, p_offset: 0 }) : null,
  ]);
  if (dishes?.error || expenses?.error) return { status: financeFailure(dishes?.error ?? expenses?.error ?? null) } as const;
  if (dishes) {
    const list = parseDishes(dishes.data);
    if (list.total > maxExportRows) return { status: "too-many" } as const;
    const totals = list.rows.reduce((sum, row) => ({ quantity: sum.quantity + row.quantity, revenue: sum.revenue + row.revenue, cost: sum.cost + row.cost, profit: sum.profit + row.profit }), { quantity: 0, revenue: 0, cost: 0, profit: 0 });
    tables.dishes = {
      name: "Theo món",
      header: ["Món", "Số lượng", "Doanh thu (VND)", "Giá vốn (VND)", "Lợi nhuận gộp (VND)", "Biên lợi nhuận (%)", "Phần chưa có giá vốn"],
      rows: list.rows.map((row) => [row.name, row.quantity, row.revenue, row.cost, row.profit, row.margin ?? "", row.uncosted]),
      total: ["Tổng", totals.quantity, totals.revenue, totals.cost, totals.profit, "", ""],
    };
  }
  if (expenses) {
    const list = expenses.data as { total: number; amount: number; rows: ExpenseRow[] };
    if (Number(list.total) > maxExportRows) return { status: "too-many" } as const;
    tables.expenses = {
      name: "Chi phí",
      header: ["Ngày", "Khoản chi", "Danh mục", "Số tiền (VND)", "Ghi chú", "Người ghi"],
      rows: list.rows.map((row) => [row.spent_on, row.title, isExpenseCategory(row.category) ? expenseCategories[row.category] : row.category,
        Number(row.amount_vnd), row.note, row.created_by_name ?? ""]),
      total: ["Tổng", "", "", Number(list.amount), "", ""],
    };
  }
  return { status: "ok", summary, tables } as const;
}
