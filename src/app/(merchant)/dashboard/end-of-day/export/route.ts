import { monitorRoute } from "@/lib/monitoring/collector";
import { fulfillmentLabels, paymentGroupLabels, paymentKey, paymentMethods } from "@/lib/day-report";
import { downloadHeaders, sheet, workbook } from "@/lib/spreadsheet-xml";
import { loadDayReport } from "../report-data";

const methodLabels: Record<string, string> = Object.fromEntries(paymentMethods.map((method) => [method.key, method.label]));
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

async function handle(request: Request) {
  const result = await loadDayReport(new URL(request.url).searchParams.get("date") ?? undefined);
  if (result.status === "forbidden") return new Response("Chỉ chủ quán được xuất báo cáo cuối ngày.", { status: 403 });
  if (result.status !== "ok") return new Response(result.status === "too-many" ? "Ngày này có quá nhiều đơn để xuất." : "Chưa tải được số liệu báo cáo.", { status: result.status === "no-store" ? 404 : 400 });
  const { report, store, day } = result;

  const summary = sheet("Tổng quan", ["Chỉ số", "Giá trị"], [
    ["Cửa hàng", store.name],
    ["Ngày", day.day],
    ["Tổng tiền đã thu (VND)", report.total.amount],
    ["Số đơn đã thu", report.total.orders],
    ["Giá trị trung bình mỗi đơn (VND)", report.average],
    ["Tiền mặt (VND)", report.groups.cash.amount],
    ["Chuyển khoản (VND)", report.groups.transfer.amount],
    ["Tại bàn - chưa ghi cách trả (VND)", report.groups.unknown.amount],
    ["Giảm giá đã áp dụng (VND)", report.discount],
    ["Phí giao hàng đã thu (VND)", report.deliveryFees],
    ["Đơn đặt trong ngày", report.placed.total],
    ["Đơn hoàn tất", report.placed.completed],
    ["Đơn chưa thu tiền (chưa hủy)", report.placed.unpaid],
    ["Tiền chưa thu (VND)", report.placed.unpaidAmount],
    ["Đơn hủy / từ chối", report.placed.cancelled],
    ["Ghi chú", "Tính theo thời điểm nhận tiền, giờ Việt Nam; không tính đơn hủy hoặc từ chối."],
  ]);
  const shifts = sheet("Theo ca", ["Ca", "Từ", "Đến", "Số đơn", "Tiền mặt (VND)", "Chuyển khoản (VND)", "Chưa ghi (VND)", "Tổng (VND)"],
    report.shifts.map((shift) => [shift.name, shift.start, shift.end, shift.orders, shift.cash, shift.transfer, shift.unknown, shift.amount]),
    ["Cả ngày", "", "", report.total.orders, report.groups.cash.amount, report.groups.transfer.amount, report.groups.unknown.amount, report.total.amount]);
  const methods = sheet("Theo thanh toán", ["Cách thanh toán", "Nhóm", "Số đơn", "Số tiền (VND)"],
    report.methods.filter((method) => method.orders > 0).map((method) => [method.label, paymentGroupLabels[method.group], method.orders, method.amount]),
    ["Tổng", "", report.total.orders, report.total.amount]);
  const hours = sheet("Theo giờ", ["Khung giờ", "Số đơn", "Số tiền (VND)"],
    report.hours.map((hour, index) => [`${String(index).padStart(2, "0")}:00-${String(index + 1).padStart(2, "0")}:00`, hour.orders, hour.amount]).filter((row) => row[1] !== 0));
  const dishes = sheet("Món bán ra", ["Món", "Số lượng", "Thành tiền trước giảm giá (VND)"],
    report.dishes.map((dish) => [dish.name, dish.quantity, dish.amount]));
  const orders = sheet("Đơn đã thu", ["Giờ thu", "Mã đơn", "Khách / bàn", "Cách nhận", "Thanh toán", "Tạm tính (VND)", "Giảm giá (VND)", "Phí giao (VND)", "Tổng (VND)"],
    report.orders.map((order) => [clock.format(new Date(order.payment_confirmed_at)), order.public_code,
      order.table_name_snapshot ? `Bàn ${order.table_name_snapshot}` : order.customer_name, fulfillmentLabels[order.fulfillment] ?? order.fulfillment,
      methodLabels[paymentKey(order)] ?? order.payment_method, Number(order.subtotal_vnd), Number(order.discount_vnd), Number(order.delivery_fee_vnd), Number(order.total_vnd)]),
    ["Tổng", "", "", "", "", "", report.discount, report.deliveryFees, report.total.amount]);

  return new Response(workbook([summary, shifts, methods, hours, dishes, orders]), {
    headers: downloadHeaders("application/vnd.ms-excel; charset=utf-8", `bao-cao-cuoi-ngay-${day.day}.xls`),
  });
}

export const GET = monitorRoute("/dashboard/end-of-day/export", "GET", handle);
