import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import OrderBadge, { PaymentBadge } from "@/components/ui/order-badge";
import Pager from "@/components/ui/pager";
import OrderDetailsModal from "@/components/retail/order-details-modal";
import { closedOrderStatuses, orderPaymentState } from "@/lib/order-refunds";
import "../admin-list.css";

export const metadata: Metadata = { title: "Đơn hàng toàn nền tảng | Quản trị" };

const orderStatusLabels: Record<string, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  preparing: "Đang chuẩn bị",
  ready: "Sẵn sàng nhận / giao",
  out_for_delivery: "Đang giao",
  completed: "Hoàn tất",
  cancelled: "Đã hủy",
  rejected: "Đã từ chối",
};

const paymentMethodLabels: Record<string, string> = {
  cash_on_pickup: "Tiền mặt khi nhận tại quán",
  cash_on_delivery: "Tiền mặt khi nhận hàng",
  bank_transfer: "Chuyển khoản QR",
  pay_at_counter: "Trả tại quầy (gọi tại bàn)",
};

const fulfillmentLabels: Record<string, string> = {
  pickup: "Nhận tại quán",
  delivery: "Giao tận nơi",
  dine_in: "Ăn tại bàn",
};

const paymentStatusLabels: Record<string, string> = {
  unpaid: "Chưa thanh toán",
  awaiting_payment: "Chờ cửa hàng xác nhận",
  paid: "Đã xác nhận thanh toán",
  not_collected: "Chưa nhận tiền (đơn đã hủy)",
};
/** Closed orders whose money is a refund matter; not choices of the filter. */
const refundLabels: Record<string, string> = { refund_due: "Chờ hoàn tiền", refunded: "Đã hoàn tiền" };
const closedStatuses = `(${closedOrderStatuses.join(",")})`;

const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const formatPrice = (value: number) => `${Number(value).toLocaleString("vi-VN")}₫`;

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  const [query, supabase] = await Promise.all([searchParams, createClient()]);
  await requirePlatformPermission(supabase, "orders.view");
  const pageSize = 20;
  const rawPage = Number(query.page ?? 1);
  let currentPage = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 100_000 ? rawPage : 1;
  const search = (typeof query.q === "string" ? query.q : "")
    .trim()
    .replace(/[^\p{L}\p{N}\s+-.]/gu, "")
    .slice(0, 60)
    .trim();
  const validStatuses = Object.keys(orderStatusLabels);
  const status = typeof query.status === "string" && validStatuses.includes(query.status) ? query.status : "";
  const validPaymentStatuses = Object.keys(paymentStatusLabels);
  const paymentStatus = typeof query.payment_status === "string" && validPaymentStatuses.includes(query.payment_status)
    ? query.payment_status
    : "";
  const fulfillment = typeof query.fulfillment === "string" && Object.hasOwn(fulfillmentLabels, query.fulfillment) ? query.fulfillment : "";
  const storeId = typeof query.store_id === "string" ? query.store_id : "";

  const [{ data: stores, error: storesError }] = await Promise.all([
    supabase.from("stores").select("id, name, slug").order("name"),
  ]);
  const storeRows = stores ?? [];
  const validStoreId = storeRows.some((store) => store.id === storeId) ? storeId : "";

  async function fetchOrders(page: number) {
    let ordersQuery = supabase
      .from("orders")
      .select("id, store_id, public_code, customer_name, customer_phone, customer_note, status, fulfillment, delivery_address, delivery_latitude, delivery_longitude, delivery_distance_m, delivery_fee_vnd, payment_method, payment_status, payment_reference, promotion_code, discount_vnd, cancellation_request_status, cancellation_request_reason, cancellation_requested_at, refunded_at, total_vnd, created_at", { count: "exact" })
      .order("created_at", { ascending: false });
    if (search) {
      ordersQuery = ordersQuery.or(
        `public_code.ilike.%${search}%,customer_name.ilike.%${search}%,customer_phone.ilike.%${search}%`,
      );
    }
    if (status) ordersQuery = ordersQuery.eq("status", status);
    // Cancelling keeps payment_status, so a closed order is never listed as still waiting for money.
    if (paymentStatus === "not_collected") ordersQuery = ordersQuery.neq("payment_status", "paid").in("status", closedOrderStatuses);
    else if (paymentStatus) ordersQuery = ordersQuery.eq("payment_status", paymentStatus);
    if (paymentStatus === "unpaid" || paymentStatus === "awaiting_payment") ordersQuery = ordersQuery.not("status", "in", closedStatuses);
    if (fulfillment) ordersQuery = ordersQuery.eq("fulfillment", fulfillment);
    if (validStoreId) ordersQuery = ordersQuery.eq("store_id", validStoreId);
    return ordersQuery.range((page - 1) * pageSize, page * pageSize - 1);
  }

  const initialPage = await fetchOrders(currentPage);
  let orders = initialPage.data;
  let ordersError = initialPage.error;
  const totalOrders = initialPage.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalOrders / pageSize));
  if (currentPage > totalPages) {
    currentPage = totalPages;
    ({ data: orders, error: ordersError } = await fetchOrders(currentPage));
  }

  const orderIds = orders?.map((order) => order.id) ?? [];
  const { data: items } = orderIds.length
    ? await supabase.from("order_items").select("id, order_id, product_name_snapshot, unit_price_snapshot_vnd, quantity").in("order_id", orderIds)
    : { data: [] };
  const storeById = new Map(storeRows.map((store) => [store.id, store]));

  const filters = { q: search, store_id: validStoreId, status, payment_status: paymentStatus, fulfillment };
  const filtered = Object.values(filters).some(Boolean);
  const pageHref = (page: number) => `/admin/orders?${new URLSearchParams({ ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), page: String(page) })}`;
  const options = (labels: Record<string, string>) => Object.entries(labels).map(([key, label]) => <option value={key} key={key}>{label}</option>);

  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head"><div>
        <h1>Đơn hàng</h1>
        <p className="ui-page-meta">Theo dõi đơn hàng và thanh toán của tất cả cửa hàng. Cửa hàng là nơi xử lý đơn.</p>
      </div></header>
      {(storesError || ordersError) && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được dữ liệu đơn hàng. Hãy kiểm tra migration và quyền admin rồi tải lại trang.</p>}

      <section className="ui-card" aria-label="Danh sách đơn hàng">
        <form className="al-tools al-tools-first al-tools-many" method="get" role="search">
          <label className="ui-field al-search">Tìm đơn<input className="ui-input" type="search" name="q" maxLength={60} defaultValue={search} placeholder="Mã đơn, tên hoặc số điện thoại" /></label>
          <label className="ui-field">Cửa hàng<select className="ui-select" name="store_id" defaultValue={validStoreId}>
            <option value="">Tất cả cửa hàng</option>
            {storeRows.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select></label>
          <label className="ui-field">Trạng thái đơn<select className="ui-select" name="status" defaultValue={status}><option value="">Tất cả</option>{options(orderStatusLabels)}</select></label>
          <label className="ui-field">Thanh toán<select className="ui-select" name="payment_status" defaultValue={paymentStatus}><option value="">Tất cả</option>{options(paymentStatusLabels)}</select></label>
          <label className="ui-field">Hình thức nhận<select className="ui-select" name="fulfillment" defaultValue={fulfillment}><option value="">Tất cả</option>{options(fulfillmentLabels)}</select></label>
          <button className="ui-btn" type="submit">Lọc đơn</button>
          {filtered && <Link className="ui-link" href="/admin/orders">Xóa bộ lọc</Link>}
        </form>

        {orders?.length ? <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Mã đơn</th><th scope="col">Cửa hàng</th><th scope="col">Khách hàng</th><th scope="col">Món</th><th scope="col" className="ui-num">Tổng tiền</th><th scope="col">Trạng thái</th><th scope="col">Thanh toán</th><th scope="col"><span className="sr-only">Chi tiết</span></th></tr></thead>
          <tbody>{orders.map((order) => {
            const store = storeById.get(order.store_id);
            const storeName = store?.name ?? "Cửa hàng không xác định";
            const orderItems = items?.filter((item) => item.order_id === order.id) ?? [];
            const itemPreview = orderItems.slice(0, 2).map((item) => item.product_name_snapshot).join(", ");
            const extraItemCount = Math.max(0, orderItems.length - 2);
            const distanceLabel = order.delivery_distance_m == null ? "" : `${(Number(order.delivery_distance_m) / 1000).toFixed(1)} km`;
            const cancellationPending = order.cancellation_request_status === "pending";
            const payment = orderPaymentState(order);
            const createdAt = timeFormat.format(new Date(order.created_at));
            const statusBadge = <OrderBadge status={order.status}>{order.status === "ready" && order.fulfillment === "delivery" ? "Sẵn sàng giao" : orderStatusLabels[order.status] ?? order.status}</OrderBadge>;
            const paymentMethod = paymentMethodLabels[order.payment_method] ?? order.payment_method;
            const customerContact = order.customer_phone ? <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a> : order.fulfillment === "dine_in" ? "Khách tại bàn" : null;
            return <tr key={order.id}>
              <td className="al-nowrap"><b>{order.public_code}</b><small><time dateTime={order.created_at}>{createdAt}</time></small></td>
              <td><Link className="al-store" href={`/admin/stores/${order.store_id}`} title={storeName}>{storeName}</Link>{store?.slug && <small>/{store.slug}</small>}</td>
              <td><b>{order.customer_name}</b>{customerContact && <small>{customerContact}</small>}</td>
              <td className="al-dishes">{itemPreview || "Không có thông tin món"}{extraItemCount > 0 && <small>và {extraItemCount} món khác</small>}</td>
              <td className="ui-num"><b>{formatPrice(Number(order.total_vnd))}</b></td>
              <td>{statusBadge}{cancellationPending && <small>Khách yêu cầu hủy</small>}</td>
              <td><PaymentBadge status={payment} /><small>{paymentMethod}</small></td>
              <td className="al-end">
                <OrderDetailsModal orderCode={order.public_code} subtitle={`${storeName}, ${createdAt}`} variant="admin" triggerClassName="ui-btn ui-btn-sm" triggerLabel="Chi tiết" openOnLoad={query.open_order === order.id}>
                  <div className="order-modal-overview">
                    <div><small>Cửa hàng</small><b>{storeName}</b>{store?.slug && <Link href={`/${store.slug}`} target="_blank">Xem trang cửa hàng</Link>}</div>
                    <div><small>Khách hàng</small><b>{order.customer_name}</b>{order.customer_phone ? customerContact : customerContact && <span>{customerContact}</span>}</div>
                    <div><small>Trạng thái đơn</small>{statusBadge}</div>
                    <div><small>Tổng tiền</small><b>{formatPrice(Number(order.total_vnd))}</b></div>
                    <div><small>Thanh toán</small><b>{paymentMethod}</b><span>{paymentStatusLabels[payment] ?? refundLabels[payment]}</span></div>
                    <div><small>Thời gian đặt</small><b>{createdAt}</b></div>
                  </div>
                  <section className="order-modal-section">
                    <h3>Các món trong đơn</h3>
                    <ul className="order-modal-item-list">{orderItems.map((item) => <li key={item.id}><span>{item.product_name_snapshot} × {item.quantity}</span><b>{formatPrice(Number(item.unit_price_snapshot_vnd) * item.quantity)}</b></li>)}</ul>
                    <div className="order-modal-total"><span>Tổng thanh toán</span><b>{formatPrice(Number(order.total_vnd))}</b></div>
                  </section>
                  <section className="order-modal-section">
                    <h3>Giao nhận và ghi chú</h3>
                    <div className="order-modal-facts">
                      <div><small>Hình thức nhận</small><b>{fulfillmentLabels[order.fulfillment] ?? order.fulfillment}</b></div>
                      {order.fulfillment === "delivery" && <>
                        <div><small>Địa chỉ giao hàng</small><b>{order.delivery_address || "Chưa có địa chỉ"}</b></div>
                        <div><small>Khoảng cách</small><b>{distanceLabel || "—"}</b></div>
                        <div><small>Phí giao</small><b>{formatPrice(Number(order.delivery_fee_vnd))}</b></div>
                        {order.delivery_latitude != null && order.delivery_longitude != null && <a className="delivery-map-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.delivery_latitude},${order.delivery_longitude}`)}`} target="_blank" rel="noreferrer">Mở vị trí giao trên bản đồ</a>}
                      </>}
                      {order.payment_reference && <div><small>Nội dung chuyển khoản</small><b>{order.payment_reference}</b></div>}
                      {order.customer_note && <div><small>Ghi chú khách hàng</small><b>{order.customer_note}</b></div>}
                      {Number(order.discount_vnd) > 0 && <div><small>Khuyến mãi</small><b>{order.promotion_code}, giảm {formatPrice(Number(order.discount_vnd))}</b></div>}
                    </div>
                  </section>
                  <section className="order-modal-section">
                    {cancellationPending ? <div className="ui-alert ui-alert-warning"><div>
                      <b>Khách yêu cầu hủy{order.cancellation_requested_at ? ` lúc ${timeFormat.format(new Date(order.cancellation_requested_at))}` : ""}</b>
                      <div>Lý do: {order.cancellation_request_reason || "khách không ghi."}</div>
                      <div>{order.payment_method === "bank_transfer" ? "Yêu cầu hủy đang chờ cửa hàng xem xét. Admin chỉ theo dõi; cửa hàng xử lý hủy và hoàn tiền nếu cần." : "Yêu cầu hủy đang chờ cửa hàng xem xét. Admin chỉ theo dõi trạng thái đơn."}</div>
                    </div></div> : order.cancellation_request_status === "declined"
                      ? <p className="order-modal-note">Yêu cầu hủy gần nhất đã bị cửa hàng từ chối.</p>
                      : <p className="order-modal-note">Chế độ chỉ xem: cửa hàng cập nhật trạng thái đơn và xác nhận thanh toán.</p>}
                  </section>
                </OrderDetailsModal>
              </td>
            </tr>;
          })}</tbody>
        </table></div> : !ordersError && <div className="ui-empty"><b>{filtered ? "Không có đơn hàng khớp với bộ lọc" : "Chưa có đơn hàng nào"}</b><p>{filtered ? "Thử điều kiện khác hoặc xóa bộ lọc." : "Đơn của mọi cửa hàng sẽ hiện ở đây."}</p></div>}
        <Pager page={currentPage} pages={totalPages} total={totalOrders} unit="đơn" href={pageHref} />
      </section>
    </main>
  );
}
