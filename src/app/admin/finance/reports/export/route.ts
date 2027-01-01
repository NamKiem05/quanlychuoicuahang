import { monitorRoute } from "@/lib/monitoring/collector";
import { directoryExportGuard } from "@/lib/admin/directory-export";
import { readPeriod, toCsv } from "@/lib/finance";
import { expenseCategoryLabel, monthName } from "@/lib/platform-finance";
import { downloadHeaders } from "@/lib/spreadsheet-xml";
import { createClient } from "@/lib/supabase/server";
import { loadPlatformEntries, loadPlatformMonths } from "../../finance-data";

const maxRows = 5000;

/** ?report=months|entries plus the period of the page. Expenses are negative in "entries", so the column adds up to the profit. */
async function handle(request: Request) {
  const denied = await directoryExportGuard("finance.view");
  if (denied) return denied;
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const period = readPeriod(query, new Date(), "this_year");
  const supabase = await createClient();
  const failed = () => new Response("Chưa tải được số liệu báo cáo.", { status: 500 });
  const file = (name: string, body: string) => new Response(body, { headers: downloadHeaders("text/csv; charset=utf-8", `${name}-${period.from}_${period.to}.csv`) });

  if (query.report === "months") {
    const { months, error } = await loadPlatformMonths(supabase, period);
    if (error) return failed();
    const sum = (key: "payments" | "revenue" | "expenses" | "profit") => months.reduce((total, row) => total + row[key], 0);
    return file("growdesk-thu-chi-theo-thang", toCsv(["Tháng", "Lần thanh toán", "Doanh thu gói", "Chi phí", "Lợi nhuận ròng"],
      [...months.map((row) => [monthName(row.month), row.payments, row.revenue, row.expenses, row.profit]), ["Cả kỳ", sum("payments"), sum("revenue"), sum("expenses"), sum("profit")]]));
  }
  if (query.report === "entries") {
    const { entries, error } = await loadPlatformEntries(supabase, period, maxRows + 1);
    if (error) return failed();
    if (entries.length > maxRows) return new Response(`Kỳ này có hơn ${maxRows.toLocaleString("vi-VN")} dòng. Hãy chọn khoảng thời gian ngắn hơn.`, { status: 400 });
    return file("growdesk-tung-khoan-thu-chi", toCsv(["Ngày", "Loại", "Nội dung", "Cửa hàng hoặc danh mục", "Mã", "Số tiền"],
      entries.map((row) => [row.day, row.kind === "income" ? "Thu" : "Chi", row.title, row.kind === "income" ? row.detail : expenseCategoryLabel(row.detail), row.kind === "income" ? row.ref : "", row.amount])));
  }
  return new Response("Không có báo cáo này.", { status: 400 });
}

export const GET = monitorRoute("/admin/finance/reports/export", "GET", handle);
