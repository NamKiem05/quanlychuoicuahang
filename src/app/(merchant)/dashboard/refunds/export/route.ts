import { monitorRoute } from "@/lib/monitoring/collector";
import { maxRefundExport, readRefundFilters, refundsCsv } from "@/lib/refunds";
import { loadRefunds } from "../refunds-data";

/** Refunds recorded between the dates of the page, as CSV (owner and manager, like the page). */
async function handle(request: Request) {
  const filters = readRefundFilters({ ...Object.fromEntries(new URL(request.url).searchParams), tab: "done", page: "1" });
  if (filters.error) return new Response(filters.error, { status: 400 });
  const rows = [];
  // store_refunds returns at most 200 rows a call.
  for (let offset = 0; offset < maxRefundExport; offset += 200) {
    const result = await loadRefunds(filters, 200, offset);
    if (result.status === "forbidden") return new Response("Chỉ chủ cửa hàng và quản lý xuất được danh sách hoàn tiền.", { status: 403 });
    if (result.status !== "ok") return new Response("Chưa tải được danh sách hoàn tiền.", { status: result.status === "no-store" ? 404 : 500 });
    if (result.total > maxRefundExport) {
      return new Response(`Có hơn ${maxRefundExport.toLocaleString("vi-VN")} khoản hoàn tiền. Hãy thu hẹp khoảng ngày trước khi xuất.`, { status: 400 });
    }
    rows.push(...result.rows);
    if (result.rows.length < 200 || rows.length >= result.total) break;
  }
  return new Response(refundsCsv(rows), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="hoan-tien-${filters.from}-${filters.to}.csv"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}

export const GET = monitorRoute("/dashboard/refunds/export", "GET", handle);
