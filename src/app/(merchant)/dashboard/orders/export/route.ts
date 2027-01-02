import { monitorRoute } from "@/lib/monitoring/collector";
import { formatVnd } from "@/lib/finance";
import { aboutLines, downloadHeaders, rangeText, workbook, xlsxType } from "@/lib/xlsx";
import { exportOrders, methodLabels } from "../export-data";
import { foodTabs } from "../order-filters";

/** The orders matching the filters of the page, as Excel. */
async function handle(request: Request) {
  const result = await exportOrders(Object.fromEntries(new URL(request.url).searchParams));
  if ("error" in result) return new Response(result.error, { status: 400 });
  const { store, filters, orders, statusLabels } = result;
  const labels: Record<string, string> = statusLabels;
  const status = foodTabs.find((tab) => tab.key === filters.filter_status)?.label ?? labels[filters.filter_status];
  const scope = [
    `Ngày đặt: ${rangeText(filters.from, filters.to)}`,
    filters.filter_status && `trạng thái: ${status}`,
    filters.payment && `thanh toán: ${methodLabels[filters.payment]}`,
    filters.q && `tìm: ${filters.q}`,
    filters.min && `từ ${formatVnd(Number(filters.min))}`,
    filters.max && `đến ${formatVnd(Number(filters.max))}`,
  ].filter(Boolean).join("; ");
  const file = workbook({
    about: aboutLines(store.name, `${scope}. ${orders.length.toLocaleString("vi-VN")} đơn`),
    sheets: [{
      name: "Đơn hàng", title: "Danh sách đơn hàng",
      columns: [
        { label: "Mã đơn" }, { label: "Ngày đặt", kind: "datetime" }, { label: "Khách hàng" }, { label: "Số điện thoại", kind: "center" },
        { label: "Trạng thái", kind: "center" }, { label: "Phương thức thanh toán" }, { label: "Tổng tiền", kind: "money" },
      ],
      rows: orders.map((order) => [order.public_code, order.created_at, order.customer_name, order.customer_phone,
        labels[order.status] ?? order.status, methodLabels[order.payment_method] ?? order.payment_method, Number(order.total_vnd)]),
    }],
  });
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  return new Response(file, { headers: downloadHeaders(xlsxType, `don-hang-${today}.xlsx`) });
}

export const GET = monitorRoute("/dashboard/orders/export", "GET", handle);
