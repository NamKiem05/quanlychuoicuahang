import { monitorRoute } from "@/lib/monitoring/collector";
import { fulfillmentLabels, paymentGroupLabels, paymentKey, paymentMethods, tableLabel } from "@/lib/day-report";
import { aboutLines, downloadHeaders, rangeText, workbook, xlsxType, type ReportSheet } from "@/lib/xlsx";
import { loadDayReport } from "../report-data";

const methodLabels: Record<string, string> = Object.fromEntries(paymentMethods.map((method) => [method.key, method.label]));
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

async function handle(request: Request) {
  const result = await loadDayReport(new URL(request.url).searchParams.get("date") ?? undefined);
  if (result.status === "forbidden") return new Response("Chỉ chủ quán được xuất báo cáo cuối ngày.", { status: 403 });
  if (result.status !== "ok") return new Response(result.status === "too-many" ? "Ngày này có quá nhiều đơn để xuất." : "Chưa tải được số liệu báo cáo.", { status: result.status === "no-store" ? 404 : 400 });
  const { report, store, day } = result;

  const sheets: ReportSheet[] = [{
    name: "Tổng quan", title: "Báo cáo cuối ngày",
    note: "Tính theo thời điểm nhận tiền, giờ Việt Nam; không tính đơn hủy hoặc từ chối.",
    facts: [
      { section: "Tiền đã thu" },
      { label: "Tổng tiền đã thu", value: report.total.amount, kind: "money", strong: true },
      { label: "Tiền mặt", value: report.groups.cash.amount, kind: "money" },
      { label: "Chuyển khoản", value: report.groups.transfer.amount, kind: "money" },
      { label: "Tại bàn, chưa ghi cách trả", value: report.groups.unknown.amount, kind: "money" },
      { label: "Số đơn đã thu", value: report.total.orders, kind: "number" },
      { label: "Giá trị trung bình mỗi đơn", value: report.average, kind: "money" },
      { label: "Giảm giá đã áp dụng", value: report.discount, kind: "money" },
      { label: "Phí giao hàng đã thu", value: report.deliveryFees, kind: "money" },
      { section: "Đơn đặt trong ngày" },
      { label: "Tổng số đơn đặt", value: report.placed.total, kind: "number", strong: true },
      { label: "Đơn hoàn tất", value: report.placed.completed, kind: "number" },
      { label: "Đơn hủy hoặc từ chối", value: report.placed.cancelled, kind: "number" },
      { label: "Đơn chưa thu tiền (chưa hủy)", value: report.placed.unpaid, kind: "number" },
      { label: "Tiền chưa thu", value: report.placed.unpaidAmount, kind: "money" },
    ],
  }, {
    name: "Theo ca", title: "Tiền thu theo ca",
    columns: [{ label: "Ca" }, { label: "Từ", kind: "center" }, { label: "Đến", kind: "center" }, { label: "Số đơn", kind: "number" },
      { label: "Tiền mặt", kind: "money" }, { label: "Chuyển khoản", kind: "money" }, { label: "Chưa ghi cách trả", kind: "money" }, { label: "Tổng", kind: "money" }],
    rows: report.shifts.map((shift) => [shift.name, shift.start, shift.end, shift.orders, shift.cash, shift.transfer, shift.unknown, shift.amount]),
    total: ["Cả ngày", "", "", report.total.orders, report.groups.cash.amount, report.groups.transfer.amount, report.groups.unknown.amount, report.total.amount],
  }, {
    name: "Theo thanh toán", title: "Tiền thu theo cách thanh toán",
    columns: [{ label: "Cách thanh toán" }, { label: "Nhóm" }, { label: "Số đơn", kind: "number" }, { label: "Số tiền", kind: "money" }],
    rows: report.methods.filter((method) => method.orders > 0).map((method) => [method.label, paymentGroupLabels[method.group], method.orders, method.amount]),
    total: ["Tổng", "", report.total.orders, report.total.amount],
  }, {
    name: "Theo giờ", title: "Tiền thu theo giờ",
    columns: [{ label: "Khung giờ", kind: "center" }, { label: "Số đơn", kind: "number" }, { label: "Số tiền", kind: "money" }],
    rows: report.hours.map((hour, index) => [`${String(index).padStart(2, "0")}:00-${String(index + 1).padStart(2, "0")}:00`, hour.orders, hour.amount]).filter((row) => row[1] !== 0),
    total: ["Tổng", report.total.orders, report.total.amount],
  }, {
    name: "Món bán ra", title: "Món bán ra trong ngày",
    columns: [{ label: "Món" }, { label: "Số lượng", kind: "number" }, { label: "Thành tiền trước giảm giá", kind: "money" }],
    rows: report.dishes.map((dish) => [dish.name, dish.quantity, dish.amount]),
    total: ["Tổng", report.dishes.reduce((sum, dish) => sum + dish.quantity, 0), report.dishes.reduce((sum, dish) => sum + dish.amount, 0)],
  }, {
    name: "Đơn đã thu", title: "Đơn đã thu tiền trong ngày",
    columns: [{ label: "Giờ thu", kind: "center" }, { label: "Mã đơn" }, { label: "Khách hoặc bàn" }, { label: "Cách nhận" }, { label: "Thanh toán" },
      { label: "Tạm tính", kind: "money" }, { label: "Giảm giá", kind: "money" }, { label: "Phí giao", kind: "money" }, { label: "Tổng", kind: "money" }],
    rows: report.orders.map((order) => [clock.format(new Date(order.payment_confirmed_at)), order.public_code,
      order.table_name_snapshot ? tableLabel(order.table_name_snapshot) : order.customer_name, fulfillmentLabels[order.fulfillment] ?? order.fulfillment,
      methodLabels[paymentKey(order)] ?? order.payment_method, Number(order.subtotal_vnd), Number(order.discount_vnd), Number(order.delivery_fee_vnd), Number(order.total_vnd)]),
    total: ["Tổng", "", "", "", "", report.orders.reduce((sum, order) => sum + Number(order.subtotal_vnd), 0), report.discount, report.deliveryFees, report.total.amount],
  }];

  return new Response(workbook({ about: aboutLines(store.name, `Ngày: ${rangeText(day.day, day.day)}`), sheets }), {
    headers: downloadHeaders(xlsxType, `bao-cao-cuoi-ngay-${day.day}.xlsx`),
  });
}

export const GET = monitorRoute("/dashboard/end-of-day/export", "GET", handle);
