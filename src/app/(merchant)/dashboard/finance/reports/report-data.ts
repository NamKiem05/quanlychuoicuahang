import { expenseCategories, isExpenseCategory, parseDishes, profitFigures, seriesWithProfit, type FinanceSummary, type Period } from "@/lib/finance";
import type { FactSheet, TableSheet } from "@/lib/xlsx";
import { financeFailure, loadSummary } from "../finance-data";
import type { getMerchantContext } from "../../data";

/** Most rows one export holds (dishes, expenses); the database caps the same. */
export const maxExportRows = 5000;

type Supabase = Awaited<ReturnType<typeof getMerchantContext>>["supabase"];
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

function summarySheet(summary: FinanceSummary): FactSheet {
  const figures = profitFigures(summary);
  const { totals } = summary;
  return {
    name: "Tổng hợp", title: "Báo cáo lợi nhuận",
    note: "Doanh thu tính theo ngày đơn hoàn tất và đã thanh toán (giờ Việt Nam). Hoàn tiền tính vào ngày ghi nhận hoàn tiền.",
    facts: [
      { section: "Doanh thu" },
      { label: "Số đơn hợp lệ", value: totals.orders, kind: "number" },
      { label: "Tiền món đã bán", value: totals.gross, kind: "money" },
      { label: "Giảm giá quán chịu", value: -totals.discount, kind: "deduction" },
      { label: "Hoàn tiền", value: -totals.refund, kind: "deduction" },
      { label: "Phí giao khách trả", value: totals.delivery, kind: "money" },
      { label: "Doanh thu ghi nhận", value: figures.revenue, kind: "money", strong: true },
      { section: "Lợi nhuận" },
      { label: "Giá vốn hàng bán", value: -figures.cost, kind: "deduction" },
      { label: "Lợi nhuận gộp", value: figures.grossProfit, kind: "money", strong: true },
      { label: "Biên lợi nhuận gộp", value: figures.grossMargin, kind: "percent" },
      { label: "Chi phí vận hành", value: -figures.expenses, kind: "deduction" },
      { label: "Lợi nhuận ròng ước tính", value: figures.netProfit, kind: "money", strong: true },
      { label: "Biên lợi nhuận ròng", value: figures.netMargin, kind: "percent" },
      { section: "Thông tin thêm" },
      { label: "Phần món chưa có giá vốn", value: totals.uncosted, kind: "number" },
      { label: "GrowDesk tài trợ giảm giá (đã tính trong doanh thu)", value: totals.sponsored, kind: "money" },
    ],
  };
}

function dailyTable(summary: FinanceSummary): TableSheet {
  const series = seriesWithProfit(summary.series);
  const sum = (key: "orders" | "revenue" | "cost" | "expenses" | "grossProfit" | "netProfit") => series.reduce((total, point) => total + point[key], 0);
  return {
    ...(summary.bucket === "month" ? { name: "Theo tháng", title: "Doanh thu và lợi nhuận theo tháng" } : { name: "Theo ngày", title: "Doanh thu và lợi nhuận theo ngày" }),
    columns: [summary.bucket === "month" ? { label: "Tháng", kind: "month" } : { label: "Ngày", kind: "date" }, { label: "Số đơn", kind: "number" }, { label: "Doanh thu", kind: "money" },
      { label: "Giá vốn", kind: "money" }, { label: "Lợi nhuận gộp", kind: "money" }, { label: "Chi phí vận hành", kind: "money" }, { label: "Lợi nhuận ròng", kind: "money" }],
    rows: series.map((point) => [summary.bucket === "month" ? point.date.slice(0, 7) : point.date, point.orders, point.revenue, point.cost, point.grossProfit, point.expenses, point.netProfit]),
    total: ["Tổng", sum("orders"), sum("revenue"), sum("cost"), sum("grossProfit"), sum("expenses"), sum("netProfit")],
  };
}

/** Everything the report page and its exports show for a period. */
export async function loadFinanceReport(supabase: Supabase, storeId: string, period: Period, kinds: readonly ReportKind[]) {
  const summaryResult = await loadSummary(supabase, storeId, period);
  if (summaryResult.status !== "ok") return { status: summaryResult.status } as const;
  const { summary } = summaryResult;
  const tables: Partial<Record<ReportKind, FactSheet | TableSheet>> = {};
  if (kinds.includes("summary")) tables.summary = summarySheet(summary);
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
      name: "Theo món", title: "Lợi nhuận theo món",
      columns: [{ label: "Món" }, { label: "Số lượng", kind: "number" }, { label: "Doanh thu", kind: "money" }, { label: "Giá vốn", kind: "money" },
        { label: "Lợi nhuận gộp", kind: "money" }, { label: "Biên lợi nhuận", kind: "percent" }, { label: "Phần chưa có giá vốn", kind: "number" }],
      rows: list.rows.map((row) => [row.name, row.quantity, row.revenue, row.cost, row.profit, row.margin ?? "", row.uncosted]),
      total: ["Tổng", totals.quantity, totals.revenue, totals.cost, totals.profit, "", ""],
    };
  }
  if (expenses) {
    const list = expenses.data as { total: number; amount: number; rows: ExpenseRow[] };
    if (Number(list.total) > maxExportRows) return { status: "too-many" } as const;
    tables.expenses = {
      name: "Chi phí", title: "Chi phí vận hành",
      columns: [{ label: "Ngày", kind: "date" }, { label: "Khoản chi" }, { label: "Danh mục" }, { label: "Số tiền", kind: "money" }, { label: "Ghi chú" }, { label: "Người ghi" }],
      rows: list.rows.map((row) => [row.spent_on, row.title, isExpenseCategory(row.category) ? expenseCategories[row.category] : row.category,
        Number(row.amount_vnd), row.note, row.created_by_name ?? ""]),
      total: ["Tổng", "", "", Number(list.amount), "", ""],
    };
  }
  return { status: "ok", summary, tables } as const;
}
