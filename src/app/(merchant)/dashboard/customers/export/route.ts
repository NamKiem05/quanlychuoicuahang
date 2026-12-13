import { monitorRoute } from "@/lib/monitoring/collector";
import { customersCsv, maxCustomersExport, readCustomerFilters } from "@/lib/customers";
import { loadCustomers } from "../customers-data";

/** The customer list with the filters of the page, as CSV (owner and manager, like the page). */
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
  return new Response(customersCsv(result.list.rows), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="khach-hang-${today}.csv"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}

export const GET = monitorRoute("/dashboard/customers/export", "GET", handle);
