import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { redirect } from "next/navigation";
import { dashboardMessages, formatPrice, getMerchantContext, orderStatusLabels } from "../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { isRefundableOrder } from "@/lib/order-refunds";
import { canConfirmOrderBankTransfer, hasOrderWorkRemaining } from "@/lib/order-processing";
import OrderPagination from "@/components/retail/order-pagination";
import OrderDetailsModal from "@/components/retail/order-details-modal";
import "@/components/retail/order-list-status.css";
import "./order-list.css";
import { foodTabs, filterParams, ordersQuery, readOrderFilters, type OrderParams } from "./order-filters";
import PrintOrdersButton from "./print-orders-button";
import OrderDetailActions from "./order-actions-menu";
import { splitItemOptions } from "@/lib/kitchen-ticket";

export const metadata: Metadata = { title: "Đơn hàng | Quản lý cửa hàng" };
// Orders are per-request (getMerchantContext awaits connection()), so this page is allowed to block.
export const instant = false;

const paymentMethodLabels: Record<string, string> = {
  cash_on_pickup: "Tiền mặt khi nhận tại quán",
  cash_on_delivery: "Tiền mặt khi nhận hàng",
  bank_transfer: "Chuyển khoản QR",
  pay_at_counter: "Trả tại quầy (gọi tại bàn)",
};

const paymentStatusLabels: Record<string, string> = {
  unpaid: "Chưa thanh toán",
  awaiting_payment: "Chờ cửa hàng xác nhận",
  paid: "Đã xác nhận thanh toán",
};

type OrderEvent = { id: number; order_id: string; event_type: string; old_value: string | null; new_value: string | null; created_at: string };
type OrderItem = {
  id: string;
  order_id: string;
  product_name_snapshot: string;
  unit_price_snapshot_vnd: number;
  quantity: number;
  products: { image_url: string | null } | null;
};
function describeEvent(event: OrderEvent) {
  const value = event.new_value ?? "";
  if (event.event_type === "status") return `Trạng thái đơn: ${orderStatusLabels[value] ?? value}`;
  if (event.event_type === "payment") return `Thanh toán: ${paymentStatusLabels[value] ?? value}`;
  if (event.event_type === "cancellation") return `Yêu cầu hủy: ${{ pending: "Chờ xử lý", accepted: "Đã chấp nhận", approved: "Đã chấp nhận", declined: "Đã từ chối" }[value] ?? value}`;
  if (event.event_type === "refund") return `Đã ghi nhận hoàn tiền${value && Number.isFinite(Number(value)) ? ` · ${formatPrice(Number(value))}` : ""}`;
  return "Đơn hàng được cập nhật";
}

export default async function MerchantOrdersPage({ searchParams }: { searchParams: Promise<OrderParams> }) {
  const [{ supabase, membership, store }, query] = await Promise.all([getMerchantContext(), searchParams]);
  if (!store) redirect("/dashboard");

  const storeId = store.id;
  const pageSize = 20;
  const rawPage = Number(query.page ?? 1);
  let currentPage = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 100_000 ? rawPage : 1;
  const filters = readOrderFilters(query);
  const search = filters.q;
  const filterStatus = filters.filter_status;
  const exportQuery = new URLSearchParams(filterParams(filters)).toString();
  async function fetchOrders(page: number) {
    const orderQuery = ordersQuery(supabase, storeId, filters);
    return (filters.error ? orderQuery.eq("id", "00000000-0000-0000-0000-000000000000") : orderQuery).range((page - 1) * pageSize, page * pageSize - 1);
  }
  const [initialPage, mode, statsResult] = await Promise.all([
    fetchOrders(currentPage),
    supabase.rpc("get_store_merchandise_mode", { target_store: storeId }),
    supabase.rpc("get_merchant_order_stats", { target_store: storeId }),
  ]);
  const orderStats = statsResult.data as { total_orders: number; revenue_vnd: number; completed_orders: number; cancelled_orders: number } | null;
  const food = mode.data === "food";
  const labels = food ? { ...orderStatusLabels, confirmed: "Chờ làm món", preparing: "Đang làm món", ready: "Món đã sẵn sàng" } : orderStatusLabels;
  const tabCounts = food ? await Promise.all(foodTabs.map(tab =>
    ordersQuery(supabase,storeId,{...filters,filter_status:tab.key},true).then(result=>result.count)
  )) : [];
  const orderLoadError = initialPage.error;
  let orders = initialPage.data;
  const totalOrders = initialPage.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalOrders / pageSize));
  if (currentPage > totalPages) {
    currentPage = totalPages;
    ({ data: orders } = await fetchOrders(currentPage));
  }
  const orderIds = orders?.map((order) => order.id) ?? [];
  const refundableOrderIds = orders?.filter(isRefundableOrder).map((order) => order.id) ?? [];
  const [{ data: orderItems, error: itemsError }, refunds] = orderIds.length
    ? await Promise.all([
      supabase.from("order_items").select("id, order_id, product_name_snapshot, unit_price_snapshot_vnd, quantity, products(image_url)").eq("store_id", storeId).in("order_id", orderIds)
        .overrideTypes<OrderItem[], { merge: false }>(),
      refundableOrderIds.length
        ? supabase.from("orders").select("id, refunded_at, refund_amount_vnd").eq("store_id", storeId).in("id", refundableOrderIds)
        : { data: [], error: null },
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  const orderEvents: OrderEvent[] = [];
  let historyError = false;
  if (orderIds.length) {
    for (let offset = 0; ; offset += 1000) {
      const result = await supabase.from("store_order_events").select("id, order_id, event_type, old_value, new_value, created_at").eq("store_id", storeId).in("order_id", orderIds).order("created_at").order("id").range(offset, offset + 999);
      if (result.error) { historyError = true; break; }
      orderEvents.push(...result.data as OrderEvent[]);
      if (result.data.length < 1000) break;
    }
  }
  const refundsByOrder = new Map((refunds.data ?? []).map((order) => [order.id, order]));
  // Separate query: before migration 202611300002 the column is missing and no reason is shown.
  const cancelledOrderIds = orders?.filter((order) => order.status === "cancelled").map((order) => order.id) ?? [];
  const { data: cancelReasonRows } = cancelledOrderIds.length
    ? await supabase.from("orders").select("id, store_cancel_reason").eq("store_id", storeId).in("id", cancelledOrderIds).not("store_cancel_reason", "is", null)
    : { data: [] };
  const cancelReasonByOrder = new Map((cancelReasonRows ?? []).map((row) => [row.id, String(row.store_cancel_reason)]));
  const message = query.message ? dashboardMessages[query.message] : undefined;


  const emptyMessage = filters.error ? "Hãy sửa bộ lọc để xem danh sách đơn." : Object.values(filterParams(filters)).some((value) => value && value !== "newest") ? "Không tìm thấy đơn phù hợp. Thử đổi hoặc xóa bộ lọc." : "Chưa có đơn hàng. Đơn khách gửi sẽ xuất hiện tại đây.";
  const orderRows = orders?.map((order) => {
            const cancellationPending = order.cancellation_request_status === "pending";
            const items = orderItems?.filter((item) => item.order_id === order.id) ?? [];
            const refund = refundsByOrder.get(order.id);
            const canConfirmTransfer = canConfirmOrderBankTransfer(order);
            const hasWorkRemaining = hasOrderWorkRemaining(order, refund?.refunded_at);
            const paymentLabel = refund
              ? refund.refunded_at ? "Đã hoàn tiền" : "Chờ hoàn tiền"
              : paymentStatusLabels[order.payment_status] ?? order.payment_status;
            const paymentIsSettled = refund ? Boolean(refund.refunded_at) : order.payment_status === "paid";
            const itemPreview = items.slice(0, 2).map((item) => item.product_name_snapshot).join(", ");
            const extraItemCount = Math.max(0, items.length - 2);
            const distanceLabel = order.delivery_distance_m == null
              ? ""
              : `${(Number(order.delivery_distance_m) / 1000).toFixed(1)} km`;
            const createdAt = new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
            const statusLabel = order.status === "ready" && food
              ? order.fulfillment === "delivery" ? "Chờ giao cho tài xế" : order.fulfillment === "dine_in" ? "Chờ mang ra bàn" : "Chờ khách lấy món"
              : order.status === "ready" && order.fulfillment === "delivery" ? "Sẵn sàng giao" : labels[order.status] ?? order.status;
            const actionProps = {food, orderId: order.id, orderCode: order.public_code, status: order.status, fulfillment: order.fulfillment, cancellationPending, canConfirmTransfer, canRefund: Boolean(refund && !refund.refunded_at && !refunds.error), owner: membership?.role === "owner", filters: filterParams(filters), page: currentPage};
            const actions = (<div className="merchant-order-row-actions">
                  {food && !itemsError && <OrderDetailActions {...actionProps} quick />}
                  <OrderDetailsModal orderCode={order.public_code} subtitle={`${order.customer_name} · ${createdAt}`} variant="admin" triggerLabel={food ? "Chi tiết" : "Xem chi tiết"} openOnLoad={query.detail === order.id}>
                    <div className="order-modal-overview">
                      <div><small>Khách hàng</small><b>{order.customer_name}</b>{order.customer_phone && <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a>}</div>
                      <div><small>Trạng thái đơn</small><span className={`status-badge status-${order.status}`}>{statusLabel}</span></div>
                      <div><small>Tổng tiền</small><b>{formatPrice(Number(order.total_vnd))}</b></div>
                      <div><small>Phương thức thanh toán</small><b>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</b></div>
                      <div><small>Trạng thái thanh toán</small><b>{paymentStatusLabels[order.payment_status] ?? order.payment_status}</b>{refund && <span>{paymentLabel}</span>}</div>
                      <div><small>Thời gian đặt</small><b>{createdAt}</b></div>
                    </div>
                    <section className="order-modal-section">
                      <h3>{food ? "Món khách đã đặt" : "Sản phẩm trong đơn"}</h3>
                      {itemsError ? <p className="order-modal-note" role="alert">Chưa tải được danh sách sản phẩm.</p> : items.length ? <ul className="order-modal-item-list">{items.map((item) => <li key={item.id}>
                        <div className="merchant-order-item-product">
                          <span className="merchant-order-item-image">
                            {item.products?.image_url
                              ? <Image src={item.products.image_url} width={48} height={48} alt="" unoptimized />
                              : <SidebarIcon name="cart" />}
                          </span>
                          <span>{item.product_name_snapshot}<small className="order-item-unit">{item.quantity} × {formatPrice(Number(item.unit_price_snapshot_vnd))}</small></span>
                        </div>
                        <b>{formatPrice(Number(item.unit_price_snapshot_vnd) * item.quantity)}</b>
                      </li>)}</ul> : <p className="order-modal-note">Không có thông tin sản phẩm.</p>}
                      <div className="order-price-breakdown"><div><span>Tiền sản phẩm</span><b>{formatPrice(Number(order.subtotal_vnd))}</b></div><div><span>Giảm giá{order.promotion_code ? ` · ${order.promotion_code}` : ""}</span><b>− {formatPrice(Number(order.discount_vnd ?? 0))}</b></div><div><span>Phí vận chuyển</span><b>{formatPrice(Number(order.delivery_fee_vnd ?? 0))}</b></div></div>
                      <div className="order-modal-total"><span>Tổng thanh toán</span><b>{formatPrice(Number(order.total_vnd))}</b></div>
                    </section>
                    <section className="order-modal-section">
                      <h3>Giao nhận và ghi chú</h3>
                      <div className="order-modal-facts">
                        <div><small>Hình thức nhận</small><b>{order.fulfillment === "delivery" ? "Giao tận nơi" : order.fulfillment === "dine_in" ? "Ăn tại bàn" : "Nhận tại cửa hàng"}</b></div>
                        {order.fulfillment === "delivery" && <>
                          <div><small>Địa chỉ giao hàng</small><b>{order.delivery_address || "Chưa có địa chỉ"}</b></div>
                          <div><small>Khoảng cách · phí giao</small><b>{distanceLabel || "—"} · {formatPrice(Number(order.delivery_fee_vnd))}</b></div>
                          {order.delivery_latitude != null && order.delivery_longitude != null && <a className="delivery-map-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.delivery_latitude},${order.delivery_longitude}`)}`} target="_blank" rel="noreferrer">Mở vị trí giao trên bản đồ ↗</a>}
                        </>}
                        {order.payment_reference && <div><small>Nội dung chuyển khoản</small><b>{order.payment_reference}</b></div>}
                        <div><small>Ghi chú khách hàng</small><b>{order.customer_note || "Không có ghi chú"}</b></div>
                      </div>
                    </section>
                    <section className="order-modal-section"><h3>Lịch sử xử lý đơn</h3><ol className="order-history"><li><b>Đơn hàng được tạo</b><time dateTime={order.created_at}>{createdAt}</time></li>{!historyError && orderEvents.filter((event) => event.order_id === order.id).map((event) => <li key={event.id}><b>{describeEvent(event)}</b><time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</time></li>)}</ol>{historyError ? <p className="order-modal-note" role="alert">Chưa tải được lịch sử. Hãy chạy migration 202611180019_order_processing_history.sql.</p> : <p className="order-modal-note">Các thay đổi được ghi nhận từ khi bật tính năng; lịch sử trước đó không được lưu.</p>}</section>
                    {(cancellationPending || order.cancellation_request_status === "declined" || refund) && <section className="order-modal-section"><h3>Thông tin xử lý</h3>
                      {cancellationPending && <p className="order-modal-note">Khách yêu cầu hủy{order.cancellation_requested_at ? ` · ${new Date(order.cancellation_requested_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` : ""}: {order.cancellation_request_reason || "Không có lý do."}</p>}
                      {order.cancellation_request_status === "declined" && <p className="order-modal-note">Yêu cầu hủy gần nhất đã bị từ chối.</p>}
                      {cancelReasonByOrder.has(order.id) && <p className="order-modal-note">Quán hủy đơn: {cancelReasonByOrder.get(order.id)}</p>}
                      {refund && <p className="order-modal-note">{refund.refunded_at ? `Đã ghi nhận hoàn ${formatPrice(Number(refund.refund_amount_vnd))} lúc ${new Date(refund.refunded_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.` : `Chờ hoàn ${formatPrice(Number(order.total_vnd))}.`}</p>}
                    </section>}
                    <OrderDetailActions {...actionProps} />
                  </OrderDetailsModal>
                </div>);
            if (food) return <tr className={`food-order-row${hasWorkRemaining ? "" : " is-order-inactive"}${order.status === "pending" ? " is-new" : ""}`} key={order.id}>
              <td className="food-cell-code"><strong className="admin-order-code">{order.public_code}</strong><small><time dateTime={order.created_at}>{createdAt}</time></small></td>
              <td className="food-cell-customer"><strong>{order.customer_name}</strong><small>{order.customer_phone ? <a href={"tel:"+order.customer_phone}>{order.customer_phone}</a> : order.fulfillment === "dine_in" ? "Khách tại bàn" : null}</small></td>
              <td className="food-cell-items">
                {itemsError ? "Chưa tải được món" : <ul className="food-order-lines">{items.map(item => {
                  const { name, options } = splitItemOptions(item.product_name_snapshot);
                  return <li key={item.id}>
                    <strong>{item.quantity} × {name}</strong>
                    <span>{formatPrice(Number(item.unit_price_snapshot_vnd))}/phần</span>
                    {options.length > 0 && <small className="food-order-line-options">{options.join(" · ")}</small>}
                  </li>;
                })}</ul>}
                {order.customer_note && <small className="food-order-note-chip">Ghi chú: {order.customer_note}</small>}
              </td>
              <td className="food-cell-fulfillment"><span className={`food-fulfillment-tag is-${order.fulfillment}`}>{order.fulfillment==="delivery" ? "Giao tận nơi" : order.fulfillment==="dine_in" ? "Tại bàn" : "Tại quán"}</span></td>
              <td className="food-cell-total"><span className="food-total-label">Tổng</span><strong>{formatPrice(Number(order.total_vnd))}</strong><small>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</small></td>
              <td className="food-cell-status"><span className={`status-badge status-${order.status}`}>{order.status==="pending" ? "Mới" : statusLabel}</span>{cancellationPending && <small>Khách yêu cầu hủy</small>}</td>
              <td className="food-cell-actions">{actions}</td>
            </tr>;
            return (
              <tr className={hasWorkRemaining ? undefined : "is-order-inactive"} key={order.id}>
                <td><b className="admin-order-code">{order.public_code}</b><small>#{order.id.slice(0, 8)}</small></td>
                <td><div className="admin-table-customer"><b>{order.customer_name}</b>{order.customer_phone && <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a>}</div></td>
                <td><div className="admin-table-products"><span>{itemPreview || "Không có thông tin sản phẩm"}</span>{extraItemCount > 0 && <small>và {extraItemCount} sản phẩm khác</small>}</div></td>
                <td><b className="admin-order-total">{formatPrice(Number(order.total_vnd))}</b></td>
                <td><span className={`status-badge status-${order.status}`}>{statusLabel}</span>{cancellationPending && <small className="merchant-cancellation-flag">Khách yêu cầu hủy</small>}</td>
                <td><div className="admin-table-payment"><span>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</span><small className={paymentIsSettled ? "is-paid" : "is-unpaid"}>{paymentLabel}</small></div></td>
                <td><time className="admin-order-time">{createdAt}</time></td>
                <td>{actions}</td>
              </tr>
            );
          });

  return (
    <main className="admin-content merchant-orders-page">
      <header className="merchant-orders-header"><div className="dashboard-kicker">QUẢN LÝ BÁN HÀNG / ĐƠN HÀNG</div>
      <h1 className="admin-page-title">{food ? "Đơn món ăn và đồ uống" : "Đơn hàng"}</h1>
      <p className="dashboard-intro">Theo dõi đơn của {store.name} và cập nhật tiến độ xử lý.</p></header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
      {orderLoadError && <p className="order-error" role="alert">Chưa tải được danh sách đơn. Hãy kiểm tra quyền Supabase và chạy các migration cần thiết, gồm migration 020 cho yêu cầu hủy đơn.</p>}
      {refunds.error && <p className="order-error" role="alert">Chưa tải được thông tin hoàn tiền. Hãy kiểm tra migration <code>202611160011_order_refunds.sql</code> trong Supabase rồi tải lại trang.</p>}
      {filters.error && <p className="order-error" role="alert">{filters.error}</p>}
      {!food && <form className="dashboard-form merchant-order-filters" method="get">
        <div className="merchant-order-filter-heading"><div><h2>Tìm kiếm & bộ lọc</h2><p>Chọn điều kiện để tìm nhanh đơn hàng cần xem.</p></div></div>
        <label>Tìm đơn<input type="search" name="q" maxLength={60} defaultValue={search} placeholder="Mã đơn, tên hoặc số điện thoại" /></label>
        <label>Trạng thái<select name="filter_status" defaultValue={filterStatus}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(labels).map(([status, label]) => <option value={status} key={status}>{label}</option>)}
        </select></label>
        <label>Phương thức thanh toán<select name="payment" defaultValue={filters.payment}><option value="">Tất cả phương thức</option>{Object.entries(paymentMethodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Từ ngày<input type="date" name="from" defaultValue={filters.from} /></label>
        <label>Đến ngày<input type="date" name="to" defaultValue={filters.to} /></label>
        <label>Giá trị từ (₫)<input type="number" name="min" min="0" step="1" defaultValue={filters.min} placeholder="Tối thiểu" /></label>
        <label>Giá trị đến (₫)<input type="number" name="max" min="0" step="1" defaultValue={filters.max} placeholder="Tối đa" /></label>
        <label>Sắp xếp<select name="sort" defaultValue={filters.sort}><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="amount_high">Giá trị cao nhất</option><option value="amount_low">Giá trị thấp nhất</option></select></label>
        <div className="merchant-order-filter-actions">
          <button className="secondary-submit" type="submit">Lọc đơn</button>
          <Link href="/dashboard/orders">Xóa bộ lọc</Link>
        </div>
      </form>}
      <section className="merchant-order-stats" aria-label="Thống kê đơn hàng">
        <article className="merchant-order-stat merchant-order-stat-blue"><span aria-hidden="true">▤</span><div><small>TỔNG ĐƠN HÀNG</small><b>{orderStats ? Number(orderStats.total_orders).toLocaleString("vi-VN") : "—"}</b><em>Toàn bộ trạng thái</em></div></article>
        <article className="merchant-order-stat merchant-order-stat-green"><span aria-hidden="true">₫</span><div><small>DOANH THU</small><b>{orderStats ? formatPrice(Number(orderStats.revenue_vnd)) : "—"}</b><em>Đơn đã thanh toán</em></div></article>
        <article className="merchant-order-stat merchant-order-stat-purple"><span aria-hidden="true">✓</span><div><small>TỈ LỆ HOÀN THÀNH</small><b>{orderStats && Number(orderStats.total_orders) > 0 ? `${(Number(orderStats.completed_orders) / Number(orderStats.total_orders) * 100).toFixed(1)}%` : orderStats ? "0%" : "—"}</b><em>{orderStats ? `${Number(orderStats.completed_orders).toLocaleString("vi-VN")} đơn hoàn tất` : "Trên tổng số đơn"}</em></div></article>
        <article className="merchant-order-stat merchant-order-stat-orange"><span aria-hidden="true">↗</span><div><small>TỈ LỆ HỦY ĐƠN</small><b>{orderStats && Number(orderStats.total_orders) > 0 ? `${(Number(orderStats.cancelled_orders) / Number(orderStats.total_orders) * 100).toFixed(1)}%` : orderStats ? "0%" : "—"}</b><em>{orderStats ? `${Number(orderStats.cancelled_orders).toLocaleString("vi-VN")} đơn hủy hoặc từ chối` : "Trên tổng số đơn"}</em></div></article>
      </section>
      {statsResult.error && <p className="merchant-order-stats-error" role="status">Chưa tải được thống kê đơn hàng. Hãy kiểm tra migration <code>202611280001_merchant_order_stats.sql</code>.</p>}
      <section className="admin-store-list admin-order-results merchant-order-results">
        {food && <>
          <nav className="food-table-tabs" aria-label="Trạng thái đơn">{foodTabs.map((tab,index)=><Link key={tab.key} aria-current={filterStatus===tab.key ? "page":undefined} href={"/dashboard/orders?"+new URLSearchParams({...filterParams(filters),filter_status:tab.key})}>{tab.label} <span>{tabCounts[index] ?? "—"}</span></Link>)}</nav>
          <form className="food-table-search" method="get">
            <input type="hidden" name="filter_status" value={filterStatus}/>
            <input type="search" name="q" aria-label="Tìm đơn" placeholder="Tìm mã đơn, tên khách, số điện thoại…" defaultValue={search}/>
            <select name="payment" aria-label="Thanh toán" defaultValue={filters.payment}><option value="">Mọi thanh toán</option>{Object.entries(paymentMethodLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
            <select name="sort" aria-label="Sắp xếp" defaultValue={filters.sort}><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="amount_high">Giá trị cao nhất</option><option value="amount_low">Giá trị thấp nhất</option></select>
            <button type="submit">Lọc</button>
          </form>
        </>}
        <div className="admin-list-heading">
          <div><h2>Danh sách đơn hàng</h2><p>Theo dõi đơn hàng và thanh toán của cửa hàng</p></div>
          <div className="merchant-order-export"><span>{totalOrders} đơn</span>{!filters.error && <><a className="merchant-order-excel" href={`/dashboard/orders/export?${exportQuery}`}><span aria-hidden="true">↓</span> Xuất Excel</a><PrintOrdersButton href={`/dashboard/orders/print?${exportQuery}`} /></>}</div>
        </div>
        <div className="admin-table-scroll">
          <table className={food ? "admin-data-table food-order-table" : "admin-data-table"}>
            <thead>{food ? <tr>{["Mã đơn","Khách hàng","Món","Giao nhận","Tổng tiền","Trạng thái","Thao tác"].map(label=><th key={label}>{label}</th>)}</tr> : <tr><th>Mã đơn</th><th>Khách hàng</th><th>{food ? "Món cần chuẩn bị" : "Sản phẩm"}</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thanh toán</th><th>Thời gian đặt</th><th>Thao tác</th></tr>}</thead>
            <tbody>
          {orderRows}
              {!orders?.length && <tr><td className="admin-table-empty" colSpan={food ? 7 : 8}>{emptyMessage}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <OrderPagination
        basePath="/dashboard/orders"
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={totalOrders}
        query={filterParams(filters)}
      />
    </main>
  );
}
