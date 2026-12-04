import { monitorRoute } from "@/lib/monitoring/collector";
import { fulfillmentLabels, paymentGroupLabels, paymentKey, paymentMethods } from "@/lib/day-report";
import { loadDayReport } from "../report-data";

type Cell = string | number;
const methodLabels: Record<string, string> = Object.fromEntries(paymentMethods.map((method) => [method.key, method.label]));
const clock = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

function escapeXml(value: unknown) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
/** Text that Excel would read as a formula is prefixed, so a customer name cannot run anything. */
function safeText(value: string) {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}
function cell(value: Cell, style?: string) {
  const type = typeof value === "number" ? "Number" : "String";
  return `<Cell${style ? ` ss:StyleID="${style}"` : ""}><Data ss:Type="${type}">${escapeXml(typeof value === "string" ? safeText(value) : value)}</Data></Cell>`;
}
function sheet(name: string, header: string[], rows: Cell[][], total?: Cell[]) {
  const body = rows.map((row) => `<Row>${row.map((value) => cell(value, typeof value === "number" ? "money" : undefined)).join("")}</Row>`).join("");
  return `<Worksheet ss:Name="${escapeXml(name)}"><Table>`
    + `<Row>${header.map((label) => cell(label, "head")).join("")}</Row>${body}`
    + (total ? `<Row>${total.map((value) => cell(value, "total")).join("")}</Row>` : "")
    + `</Table></Worksheet>`;
}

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

  const styles = `<Styles><Style ss:ID="head"><Font ss:Bold="1"/><Interior ss:Color="#E8F1FF" ss:Pattern="Solid"/></Style>`
    + `<Style ss:ID="money"><NumberFormat ss:Format="#,##0"/></Style>`
    + `<Style ss:ID="total"><Font ss:Bold="1"/><NumberFormat ss:Format="#,##0"/></Style></Styles>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>`
    + `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`
    + styles + summary + shifts + methods + hours + dishes + orders + `</Workbook>`;
  return new Response(xml, { headers: {
    "Content-Type": "application/vnd.ms-excel; charset=utf-8",
    "Content-Disposition": `attachment; filename="bao-cao-cuoi-ngay-${day.day}.xls"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}

export const GET = monitorRoute("/dashboard/end-of-day/export", "GET", handle);
