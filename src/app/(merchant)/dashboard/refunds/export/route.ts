import { monitorRoute } from "@/lib/monitoring/collector";
import { maxRefundExport, readRefundFilters, refundsSheet } from "@/lib/refunds";
import { aboutLines, downloadHeaders, rangeText, workbook, xlsxType } from "@/lib/xlsx";
import { loadRefunds } from "../refunds-data";

/** Refunds recorded between the dates of the page, as Excel (owner and manager, like the page). */
async function handle(request: Request) {
  const filters = readRefundFilters({ ...Object.fromEntries(new URL(request.url).searchParams), tab: "done", page: "1" });
  if (filters.error) return new Response(filters.error, { status: 400 });
  const rows = [];
  let storeName = "";
  // store_refunds returns at most 200 rows a call.
  for (let offset = 0; offset < maxRefundExport; offset += 200) {
    const result = await loadRefunds(filters, 200, offset);
    if (result.status === "forbidden") return new Response("Chỉ chủ cửa hàng và quản lý xuất được danh sách hoàn tiền.", { status: 403 });
    if (result.status !== "ok") return new Response("Chưa tải được danh sách hoàn tiền.", { status: result.status === "no-store" ? 404 : 500 });
    if (result.total > maxRefundExport) {
      return new Response(`Có hơn ${maxRefundExport.toLocaleString("vi-VN")} khoản hoàn tiền. Hãy thu hẹp khoảng ngày trước khi xuất.`, { status: 400 });
    }
    storeName = result.store.name;
    rows.push(...result.rows);
    if (result.rows.length < 200 || rows.length >= result.total) break;
  }
  const about = aboutLines(storeName, `Ngày ghi nhận: ${rangeText(filters.from, filters.to)}. ${rows.length.toLocaleString("vi-VN")} khoản`);
  return new Response(workbook({ about, sheets: [refundsSheet(rows)] }), {
    headers: downloadHeaders(xlsxType, `hoan-tien-${filters.from}-${filters.to}.xlsx`),
  });
}

export const GET = monitorRoute("/dashboard/refunds/export", "GET", handle);
