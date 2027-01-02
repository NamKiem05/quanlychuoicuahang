import { monitorRoute } from "@/lib/monitoring/collector";
import { readPeriod, toCsv } from "@/lib/finance";
import { aboutLines, downloadHeaders, rangeText, sheetCsvRows, workbook, xlsxType } from "@/lib/xlsx";
import { getFinanceAccess } from "../../finance-data";
import { isReportKind, loadFinanceReport, maxExportRows, reportKinds, type ReportKind } from "../report-data";

const slugs: Record<ReportKind | "all", string> = { all: "tai-chinh", summary: "loi-nhuan", daily: "doanh-thu-theo-ngay", expenses: "chi-phi", dishes: "theo-mon" };

/**
 * Finance reports of the active store for a period (owner, finance plan): ?report=all|summary|daily|
 * expenses|dishes&format=xlsx|csv plus the period of the page. CSV holds one report; Excel holds all asked.
 */
async function handle(request: Request) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const access = await getFinanceAccess();
  if (access.status === "plan") return new Response("Gói hiện tại chưa có Quản lý lợi nhuận.", { status: 403 });
  if (access.status !== "ok") return new Response("Chỉ chủ quán xuất được báo cáo tài chính.", { status: 403 });
  const { context: { supabase }, store } = access;

  const report = query.report === "all" || !query.report ? "all" : isReportKind(query.report) ? query.report : null;
  if (!report) return new Response("Không có báo cáo này.", { status: 400 });
  const format = query.format === "csv" ? "csv" : "xlsx";
  if (format === "csv" && report === "all") return new Response("Hãy chọn một báo cáo để xuất CSV.", { status: 400 });
  const kinds = report === "all" ? (Object.keys(reportKinds) as ReportKind[]) : [report];

  const period = readPeriod(query, new Date());
  const result = await loadFinanceReport(supabase, store.id, period, kinds);
  if (result.status === "too-many") return new Response(`Kỳ này có hơn ${maxExportRows.toLocaleString("vi-VN")} dòng. Hãy chọn khoảng thời gian ngắn hơn.`, { status: 400 });
  if (result.status !== "ok") return new Response(result.status === "forbidden" ? "Không có quyền." : "Chưa tải được số liệu báo cáo.", { status: result.status === "forbidden" ? 403 : 500 });

  const tables = kinds.map((kind) => result.tables[kind]!).filter(Boolean);
  const filename = `bao-cao-${slugs[report]}-${period.from}_${period.to}.${format}`;
  const about = aboutLines(store.name, `Kỳ báo cáo: ${rangeText(period.from, period.to)}`);
  if (format === "csv") {
    const { header, rows } = sheetCsvRows(tables[0], about.slice(0, 2));
    return new Response(toCsv(header, rows), {
      headers: downloadHeaders("text/csv; charset=utf-8", filename),
    });
  }
  return new Response(workbook({ about, sheets: tables }), {
    headers: downloadHeaders(xlsxType, filename),
  });
}

export const GET = monitorRoute("/dashboard/finance/reports/export", "GET", handle);
