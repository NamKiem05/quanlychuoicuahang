import { monitorRoute } from "@/lib/monitoring/collector";
import { customerSegments, customersSheet, maxCustomersExport, readCustomerFilters } from "@/lib/customers";
import { aboutLines, downloadHeaders, workbook, xlsxType } from "@/lib/xlsx";
import { loadCustomers } from "../customers-data";

/** The customer list with the filters of the page, as Excel (owner and manager, like the page). */
async function handle(request: Request) {
  const filters = readCustomerFilters(Object.fromEntries(new URL(request.url).searchParams));
  const result = await loadCustomers({ ...filters }, maxCustomersExport, 0);
  if (result.status === "plan") return new Response("Gói hiện tại chưa có Quản lý khách hàng.", { status: 403 });
  if (result.status === "forbidden") return new Response("Chỉ chủ quán và quản lý xuất được danh sách khách hàng.", { status: 403 });
  if (result.status !== "ok") return new Response("Chưa tải được danh sách khách hàng.", { status: result.status === "no-store" ? 404 : 500 });
  if (result.list.total > maxCustomersExport) {
    return new Response(`Có hơn ${maxCustomersExport.toLocaleString("vi-VN")} khách phù hợp. Hãy thu hẹp bộ lọc trước khi xuất.`, { status: 400 });
  }
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const scope = `Nhóm: ${customerSegments[filters.segment]}${filters.q ? `; tìm: ${filters.q}` : ""}. ${result.list.rows.length.toLocaleString("vi-VN")} khách`;
  return new Response(workbook({ about: aboutLines(result.store.name, scope), sheets: [customersSheet(result.list.rows)] }), {
    headers: downloadHeaders(xlsxType, `khach-hang-${today}.xlsx`),
  });
}

export const GET = monitorRoute("/dashboard/customers/export", "GET", handle);
