import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatPrice, orderStatusLabels, requireDashboardPage } from "../../data";
import { paymentMethodLabels } from "../../orders/order-details-data";
import { loadCustomer } from "../customers-data";
import { Avatar, CustomerIcon, relativeDay } from "../customer-ui";
import "../customers.css";

export const metadata: Metadata = { title: "Khách hàng | GrowDesk" };

const dateTime = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const day = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const fulfillmentLabels: Record<string, string> = { delivery: "Giao tận nơi", pickup: "Tự đến lấy", dine_in: "Tại bàn" };

/** One customer (by phone): who they are, what they spend, what they like and their latest orders. */
export default async function CustomerPage({ params }: { params: Promise<{ key: string }> }) {
  await requireDashboardPage("/dashboard/customers");
  const { key } = await params;
  const result = await loadCustomer(key);
  if (result.status === "no-store") redirect("/dashboard");
  if (result.status === "plan") redirect("/merchant-plan?message=feature-required&feature=customers");
  if (result.status === "not-found") notFound();
  if (result.status !== "ok") {
    return <main className="admin-content cu-page"><BackLink />
      <p className="admin-error" role="alert">{result.status === "migration" ? "Cần chạy migration 202612060010_store_customers.sql trước khi xem khách hàng."
        : result.status === "forbidden" ? "Chỉ chủ quán và quản lý xem được thông tin khách hàng." : "Chưa tải được thông tin khách. Vui lòng tải lại trang."}</p></main>;
  }
  const customer = result.customer;
  const average = customer.orders ? Math.round(customer.spent / customer.orders) : 0;
  const topQuantity = customer.dishes[0]?.quantity ?? 0;

  return (
    <main className="admin-content cu-page">
      <BackLink />
      <section className="cu-card cu-profile">
        <Avatar name={customer.name} large />
        <div className="cu-profile-main">
          <h1>{customer.name}</h1>
          <ul className="cu-contact">
            <li><CustomerIcon name="phone" /><a href={`tel:${customer.key}`}>{customer.phone}</a></li>
            {customer.email && <li><CustomerIcon name="mail" /><a href={`mailto:${customer.email}`}>{customer.email}</a></li>}
            {customer.address && <li><CustomerIcon name="pin" /><span>{customer.address}</span></li>}
          </ul>
          <p className="cu-since">Khách từ {day.format(new Date(customer.first_at))} · đặt gần nhất {relativeDay(customer.last_at).toLocaleLowerCase("vi-VN")}{customer.has_account ? " · có tài khoản" : ""}</p>
        </div>
      </section>

      <section className="cu-kpis" aria-label="Số liệu của khách">
        <Figure label="Số đơn" value={String(customer.orders)} note={customer.cancelled ? `${customer.cancelled} đơn bị hủy` : "không có đơn hủy"} />
        <Figure label="Tổng chi" value={formatPrice(customer.spent)} note="đơn đã thanh toán" />
        <Figure label="Trung bình / đơn" value={formatPrice(average)} note="theo số đơn" />
        <Figure label="Cách nhận" value={`${customer.delivery_orders} giao · ${customer.pickup_orders} lấy`} note="giao tận nơi · tự đến lấy" />
      </section>

      <div className="cu-detail-grid">
        <section className="cu-card" aria-labelledby="cu-dishes-title">
          <h2 id="cu-dishes-title" className="cu-card-title"><CustomerIcon name="dish" /> Món hay gọi</h2>
          {customer.dishes.length ? <ol className="cu-dishes">{customer.dishes.map((dish) => <li key={dish.name}>
            <div><b>{dish.name}</b><small>{dish.quantity} phần · {dish.orders} đơn</small></div>
            <span className="cu-bar" aria-hidden="true"><i style={{ width: `${topQuantity ? Math.max(8, Math.round(dish.quantity * 100 / topQuantity)) : 0}%` }} /></span>
          </li>)}</ol> : <p className="cu-empty">Chưa có món nào.</p>}
        </section>

        <section className="cu-card" aria-labelledby="cu-orders-title">
          <h2 id="cu-orders-title" className="cu-card-title"><CustomerIcon name="bag" /> Đơn gần đây <small>{customer.recent.length < customer.orders + customer.cancelled ? "50 đơn mới nhất" : `${customer.recent.length} đơn`}</small></h2>
          <div className="cu-table-wrap"><table className="cu-table cu-history">
            <thead><tr><th scope="col">Đơn</th><th scope="col">Thời gian</th><th scope="col">Cách nhận · thanh toán</th><th scope="col">Trạng thái</th><th scope="col" className="is-num">Tổng</th></tr></thead>
            <tbody>{customer.recent.map((order) => <tr key={order.id}>
              <td className="cu-o-code"><Link className="cu-code" href={`/dashboard/orders/${order.id}`}>{order.public_code}</Link></td>
              <td className="cu-when">{dateTime.format(new Date(order.created_at))}</td>
              <td className="cu-o-how">{fulfillmentLabels[order.fulfillment] ?? order.fulfillment}<small>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</small></td>
              <td className="cu-o-status"><span className="cu-status" data-status={order.status}>{orderStatusLabels[order.status] ?? order.status}</span></td>
              <td className="is-num cu-o-total"><b>{formatPrice(Number(order.total_vnd))}</b><small>{order.payment_status === "paid" ? "Đã thanh toán" : "Chưa thanh toán"}</small></td>
            </tr>)}</tbody>
          </table></div>
        </section>
      </div>
    </main>
  );
}

function BackLink() {
  return <Link className="cu-back" href="/dashboard/customers"><CustomerIcon name="back" /> Khách hàng</Link>;
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return <article className="cu-kpi is-plain"><div><small>{label}</small><b>{value}</b><small>{note}</small></div></article>;
}
