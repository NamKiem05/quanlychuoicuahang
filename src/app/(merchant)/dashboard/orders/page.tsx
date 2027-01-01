import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dashboardMessages, formatPrice, getStoreMode, orderStatusLabels, requireDashboardPage } from "../data";
import OrderBadge from "@/components/ui/order-badge";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import OrderPagination from "@/components/retail/order-pagination";
import OrderDetailsModal from "@/components/retail/order-details-modal";
import "./order-list.css";
import { foodTabs, filterParams, ordersQuery, readOrderFilters, type OrderParams } from "./order-filters";
import PrintOrdersButton from "./print-orders-button";
import { splitItemOptions } from "@/lib/kitchen-ticket";
import { loadOrderDetails, orderStatusLabel, paymentMethodLabels, paymentLabelOf, type OrderRow } from "./order-details-data";
import OrderDetailBody from "./order-detail-body";

export const metadata: Metadata = { title: "Lịch sử đơn hàng | Quản lý cửa hàng" };
// Orders are per-request (getMerchantContext awaits connection()), so this page is allowed to block.
export const instant = false;

/*
 * Order history: every order of the store (online and dine-in), filtered, exported and opened in a
 * read-only detail dialog. Orders are processed on /dashboard/online-orders and /dashboard/table-orders.
 */
export default async function MerchantOrderHistoryPage({ searchParams }: { searchParams: Promise<OrderParams> }) {
  const [{ supabase, store }, query] = await Promise.all([requireDashboardPage("/dashboard/orders"), searchParams]);
  if (!store) redirect("/dashboard");

  const storeId = store.id;
  const pageSize = 20;
  const rawPage = Number(query.page ?? 1);
  const requestedPage = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 100_000 ? rawPage : 1;
  const filters = readOrderFilters(query);
  const search = filters.q;
  const filterStatus = filters.filter_status;
  const exportQuery = new URLSearchParams(filterParams(filters)).toString();
  async function fetchOrders(page: number) {
    const orderQuery = ordersQuery(supabase, storeId, filters);
    return (filters.error ? orderQuery.eq("id", "00000000-0000-0000-0000-000000000000") : orderQuery).range((page - 1) * pageSize, page * pageSize - 1);
  }
  // The list with its details, and the store mode with the tab counts, do not wait for each other.
  async function loadPage() {
    const initialPage = await fetchOrders(requestedPage);
    let orders = initialPage.data as OrderRow[] | null;
    const totalPages = Math.max(1, Math.ceil((initialPage.count ?? 0) / pageSize));
    const currentPage = Math.min(requestedPage, totalPages);
    if (currentPage !== requestedPage) orders = (await fetchOrders(currentPage)).data as OrderRow[] | null;
    return { initialPage, orders, currentPage, totalPages, details: await loadOrderDetails(supabase, storeId, orders ?? []) };
  }
  async function loadMode() {
    const mode = await getStoreMode(storeId);
    const tabCounts = mode === "food" ? await Promise.all(foodTabs.map(tab =>
      ordersQuery(supabase,storeId,{...filters,filter_status:tab.key},true).then(result=>result.count)
    )) : [];
    return { mode, tabCounts };
  }
  const [{ initialPage, orders, currentPage, totalPages, details }, { mode, tabCounts }, statsResult] = await Promise.all([
    loadPage(),
    loadMode(),
    supabase.rpc("get_merchant_order_stats", { target_store: storeId }),
  ]);
  const orderStats = statsResult.data as { total_orders: number; revenue_vnd: number; completed_orders: number; cancelled_orders: number } | null;
  const food = mode === "food";
  const labels = food ? { ...orderStatusLabels, confirmed: "Chờ làm món", preparing: "Đang làm món", ready: "Món đã sẵn sàng" } : orderStatusLabels;
  const orderLoadError = initialPage.error;
  const totalOrders = initialPage.count ?? 0;
  const message = query.message ? dashboardMessages[query.message] : undefined;

  const emptyMessage = filters.error ? "Hãy sửa bộ lọc để xem danh sách đơn." : Object.values(filterParams(filters)).some((value) => value && value !== "newest") ? "Không tìm thấy đơn phù hợp. Thử đổi hoặc xóa bộ lọc." : "Chưa có đơn hàng. Đơn khách gửi sẽ xuất hiện tại đây.";
  const share = (value: number | undefined) => !orderStats ? "—"
    : `${Number(orderStats.total_orders) > 0 ? (Number(value) / Number(orderStats.total_orders) * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 }) : 0}%`;
  const orderRows = orders?.map((order) => {
            const cancellationPending = order.cancellation_request_status === "pending";
            const items = details.itemsByOrder.get(order.id) ?? [];
            const refund = details.refundsByOrder.get(order.id);
            const paymentLabel = paymentLabelOf(order, refund);
            const paymentIsSettled = refund ? Boolean(refund.refunded_at) : order.payment_status === "paid";
            const itemPreview = items.slice(0, 2).map((item) => item.product_name_snapshot).join(", ");
            const extraItemCount = Math.max(0, items.length - 2);
            const createdAt = new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
            const statusLabel = orderStatusLabel(order, food);
            const detail = (<div className="merchant-order-row-actions">
                  <OrderDetailsModal orderCode={order.public_code} subtitle={`${order.customer_name} · ${createdAt}`} variant="admin" triggerClassName="ui-btn ui-btn-sm" triggerLabel={food ? "Chi tiết" : "Xem chi tiết"} openOnLoad={query.detail === order.id}>
                    <OrderDetailBody order={order} details={details} food={food} actions={
                      // Printing does not change the order, so it stays available in the read-only history.
                      <section className="order-modal-section"><h3>In chứng từ</h3><div className="merchant-order-detail-actions">
                        <a className="ui-btn" href={`/dashboard/orders/${order.id}/document?type=invoice`} target="_blank" rel="noreferrer">In hóa đơn bán hàng</a>
                      </div></section>
                    } />
                  </OrderDetailsModal>
                </div>);
            if (food) return <tr key={order.id} data-new={order.status === "pending" || undefined}>
              <td className="oh-code"><b>{order.public_code}</b><small><time dateTime={order.created_at}>{createdAt}</time></small></td>
              <td className="oh-customer"><b>{order.customer_name}</b><small>{order.customer_phone ? <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a> : order.fulfillment === "dine_in" ? "Khách tại bàn" : null}</small></td>
              <td className="oh-items">
                {/* Only the first dish here; every dish, with its options, is in the detail dialog. */}
                {details.itemsError ? "Chưa tải được món" : items.slice(0, 1).map((item) => {
                  const { name, options } = splitItemOptions(item.product_name_snapshot);
                  return <span key={item.id} title={[name, ...options].join(" · ")}>{item.quantity} × {name}{options.length > 0 && "…"}
                    <small>{formatPrice(Number(item.unit_price_snapshot_vnd))}/phần{items.length > 1 && ` · +${items.length - 1} món khác`}</small></span>;
                })}
                {order.customer_note && <small className="oh-note">Ghi chú: {order.customer_note}</small>}
              </td>
              <td className="oh-fulfillment">{order.fulfillment === "delivery" ? "Giao tận nơi" : order.fulfillment === "dine_in" ? "Tại bàn" : "Tại quán"}</td>
              <td className="oh-total ui-num"><b>{formatPrice(Number(order.total_vnd))}</b><small>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</small></td>
              <td className="oh-status"><OrderBadge status={order.status}>{order.status === "pending" ? "Mới" : statusLabel}</OrderBadge>{cancellationPending && <small>Khách yêu cầu hủy</small>}</td>
              <td className="oh-action">{detail}</td>
            </tr>;
            return (
              <tr key={order.id}>
                <td><b className="admin-order-code">{order.public_code}</b><small>#{order.id.slice(0, 8)}</small></td>
                <td><div className="admin-table-customer"><b>{order.customer_name}</b>{order.customer_phone && <a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a>}</div></td>
                <td><div className="admin-table-products"><span>{itemPreview || "Không có thông tin sản phẩm"}</span>{extraItemCount > 0 && <small>và {extraItemCount} sản phẩm khác</small>}</div></td>
                <td><b className="admin-order-total">{formatPrice(Number(order.total_vnd))}</b></td>
                <td><OrderBadge status={order.status}>{statusLabel}</OrderBadge>{cancellationPending && <small className="merchant-cancellation-flag">Khách yêu cầu hủy</small>}</td>
                <td><div className="admin-table-payment"><span>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</span><small className={paymentIsSettled ? "is-paid" : "is-unpaid"}>{paymentLabel}</small></div></td>
                <td><time className="admin-order-time">{createdAt}</time></td>
                <td>{detail}</td>
              </tr>
            );
          });

  return (
    <main className="admin-content merchant-orders-page">
      <header className="ui-page-head">
        <h1>Lịch sử đơn hàng</h1>
        {!filters.error && <div className="ui-page-actions">
          <a className="ui-btn" href={`/dashboard/orders/export?${exportQuery}`}><SidebarIcon name="download" /> Xuất Excel</a>
          <PrintOrdersButton href={`/dashboard/orders/print?${exportQuery}`} />
        </div>}
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
      {orderLoadError && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được danh sách đơn. Hãy tải lại trang; nếu vẫn lỗi, nhắn cho chúng tôi qua nút Hỗ trợ.</p>}
      {details.refundsError && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được thông tin hoàn tiền. Hãy tải lại trang.</p>}
      {filters.error && <p className="ui-alert ui-alert-warning" role="alert">{filters.error}</p>}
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
      <section className="ui-stats oh-stats" aria-label="Thống kê đơn hàng">
        <StatCard label="Tổng đơn hàng" value={orderStats ? Number(orderStats.total_orders).toLocaleString("vi-VN") : "—"} note="Mọi trạng thái" />
        <StatCard label="Doanh thu" value={orderStats ? formatPrice(Number(orderStats.revenue_vnd)) : "—"} note="Đơn đã thanh toán" />
        <StatCard label="Tỉ lệ hoàn thành" value={share(orderStats?.completed_orders)} note={orderStats ? `${Number(orderStats.completed_orders).toLocaleString("vi-VN")} đơn hoàn tất` : undefined} />
        <StatCard label="Tỉ lệ hủy đơn" value={share(orderStats?.cancelled_orders)} note={orderStats ? `${Number(orderStats.cancelled_orders).toLocaleString("vi-VN")} đơn hủy hoặc từ chối` : undefined} />
      </section>
      {statsResult.error && <p className="ui-alert ui-alert-warning" role="status">Chưa tải được thống kê đơn hàng. Hãy tải lại trang.</p>}
      <section className={food ? "oh-list" : "admin-store-list admin-order-results merchant-order-results"}>
        {food && <div className="oh-filters">
          <nav className="ui-segmented" aria-label="Trạng thái đơn">{foodTabs.map((tab, index) => <Link key={tab.key} aria-current={filterStatus === tab.key ? "page" : undefined} href={"/dashboard/orders?" + new URLSearchParams({ ...filterParams(filters), filter_status: tab.key })}>{tab.label} <span>{tabCounts[index] ?? "—"}</span></Link>)}</nav>
          <form method="get">
            <input type="hidden" name="filter_status" value={filterStatus} />
            <input className="ui-input" type="search" name="q" aria-label="Tìm đơn" placeholder="Mã đơn, tên khách, số điện thoại" maxLength={60} defaultValue={search} />
            <select className="ui-select" name="payment" aria-label="Thanh toán" defaultValue={filters.payment}><option value="">Mọi thanh toán</option>{Object.entries(paymentMethodLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
            <select className="ui-select" name="sort" aria-label="Sắp xếp" defaultValue={filters.sort}><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="amount_high">Giá trị cao nhất</option><option value="amount_low">Giá trị thấp nhất</option></select>
            <button className="ui-btn" type="submit">Lọc</button>
          </form>
        </div>}
        {!food && <div className="admin-list-heading"><h2>Danh sách đơn hàng</h2><span>{totalOrders} đơn</span></div>}
        <div className={food ? "ui-table-wrap oh-wrap" : "admin-table-scroll"}>
          <table className={food ? "ui-table oh-table" : "admin-data-table"}>
            <thead>{food ? <tr><th>Mã đơn</th><th>Khách hàng</th><th>Món</th><th>Giao nhận</th><th className="ui-num">Tổng tiền</th><th>Trạng thái</th><th><span className="sr-only">Chi tiết</span></th></tr> : <tr><th>Mã đơn</th><th>Khách hàng</th><th>Sản phẩm</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thanh toán</th><th>Thời gian đặt</th><th>Chi tiết</th></tr>}</thead>
            <tbody>
          {orderRows}
              {!orders?.length && <tr><td className={food ? "oh-empty" : "admin-table-empty"} colSpan={food ? 7 : 8}>{emptyMessage}</td></tr>}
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
