import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { dashboardMessages, formatPrice, orderStatusLabels, requireDashboardPage } from "../data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import { hasOrderWorkRemaining } from "@/lib/order-processing";
import OrderPagination from "@/components/retail/order-pagination";
import OrderDetailsModal from "@/components/retail/order-details-modal";
import "@/components/retail/order-list-status.css";
import "./order-list.css";
import { foodTabs, filterParams, ordersQuery, readOrderFilters, type OrderParams } from "./order-filters";
import PrintOrdersButton from "./print-orders-button";
import { splitItemOptions } from "@/lib/kitchen-ticket";
import { loadOrderDetails, orderStatusLabel, paymentMethodLabels, paymentStatusLabels, type OrderRow } from "./order-details-data";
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
  let orders = initialPage.data as OrderRow[] | null;
  const totalOrders = initialPage.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalOrders / pageSize));
  if (currentPage > totalPages) {
    currentPage = totalPages;
    orders = (await fetchOrders(currentPage)).data as OrderRow[] | null;
  }
  const details = await loadOrderDetails(supabase, storeId, orders ?? []);
  const message = query.message ? dashboardMessages[query.message] : undefined;

  const emptyMessage = filters.error ? "Hãy sửa bộ lọc để xem danh sách đơn." : Object.values(filterParams(filters)).some((value) => value && value !== "newest") ? "Không tìm thấy đơn phù hợp. Thử đổi hoặc xóa bộ lọc." : "Chưa có đơn hàng. Đơn khách gửi sẽ xuất hiện tại đây.";
  const orderRows = orders?.map((order) => {
            const cancellationPending = order.cancellation_request_status === "pending";
            const items = details.itemsByOrder.get(order.id) ?? [];
            const refund = details.refundsByOrder.get(order.id);
            const hasWorkRemaining = hasOrderWorkRemaining(order, refund?.refunded_at);
            const paymentLabel = refund
              ? refund.refunded_at ? "Đã hoàn tiền" : "Chờ hoàn tiền"
              : paymentStatusLabels[order.payment_status] ?? order.payment_status;
            const paymentIsSettled = refund ? Boolean(refund.refunded_at) : order.payment_status === "paid";
            const itemPreview = items.slice(0, 2).map((item) => item.product_name_snapshot).join(", ");
            const extraItemCount = Math.max(0, items.length - 2);
            const createdAt = new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
            const statusLabel = orderStatusLabel(order, food);
            const detail = (<div className="merchant-order-row-actions">
                  <OrderDetailsModal orderCode={order.public_code} subtitle={`${order.customer_name} · ${createdAt}`} variant="admin" triggerLabel={food ? "Chi tiết" : "Xem chi tiết"} openOnLoad={query.detail === order.id}>
                    <OrderDetailBody order={order} details={details} food={food} actions={
                      // Printing does not change the order, so it stays available in the read-only history.
                      <section className="order-modal-section"><h3>In chứng từ</h3><div className="merchant-order-detail-actions">
                        <a href={`/dashboard/orders/${order.id}/document?type=invoice`} target="_blank" rel="noreferrer">In hóa đơn bán hàng</a>
                      </div></section>
                    } />
                  </OrderDetailsModal>
                </div>);
            if (food) return <tr className={`food-order-row${hasWorkRemaining ? "" : " is-order-inactive"}${order.status === "pending" ? " is-new" : ""}`} key={order.id}>
              <td className="food-cell-code"><strong className="admin-order-code">{order.public_code}</strong><small><time dateTime={order.created_at}>{createdAt}</time></small></td>
              <td className="food-cell-customer"><strong>{order.customer_name}</strong><small>{order.customer_phone ? <a href={"tel:"+order.customer_phone}>{order.customer_phone}</a> : order.fulfillment === "dine_in" ? "Khách tại bàn" : null}</small></td>
              <td className="food-cell-items">
                {/* Only the first dish here; every dish, with its options, is in the detail dialog. */}
                {details.itemsError ? "Chưa tải được món" : <ul className="food-order-lines">{items.slice(0, 1).map(item => {
                  const { name, options } = splitItemOptions(item.product_name_snapshot);
                  return <li key={item.id}>
                    <strong title={[name, ...options].join(" · ")}>{item.quantity} × {name}{(options.length > 0 || items.length > 1) && "…"}</strong>
                    <span>{formatPrice(Number(item.unit_price_snapshot_vnd))}/phần</span>
                  </li>;
                })}</ul>}
                {items.length > 1 && <small className="food-order-more">+{items.length - 1} món khác · xem chi tiết</small>}
                {order.customer_note && <small className="food-order-note-chip">Ghi chú: {order.customer_note}</small>}
              </td>
              <td className="food-cell-fulfillment"><span className={`food-fulfillment-tag is-${order.fulfillment}`}>{order.fulfillment==="delivery" ? "Giao tận nơi" : order.fulfillment==="dine_in" ? "Tại bàn" : "Tại quán"}</span></td>
              <td className="food-cell-total"><span className="food-total-label">Tổng</span><strong>{formatPrice(Number(order.total_vnd))}</strong><small>{paymentMethodLabels[order.payment_method] ?? order.payment_method}</small></td>
              <td className="food-cell-status"><span className={`status-badge status-${order.status}`}>{order.status==="pending" ? "Mới" : statusLabel}</span>{cancellationPending && <small>Khách yêu cầu hủy</small>}</td>
              <td className="food-cell-actions">{detail}</td>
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
                <td>{detail}</td>
              </tr>
            );
          });

  return (
    <main className="admin-content merchant-orders-page">
      <header className="merchant-orders-header"><div className="dashboard-kicker">QUẢN LÝ BÁN HÀNG / LỊCH SỬ ĐƠN HÀNG</div>
      <h1 className="admin-page-title">Lịch sử đơn hàng</h1>
      <p className="dashboard-intro">Tra cứu mọi đơn của {store.name}, cả đơn online lẫn đơn tại bàn. Trang này chỉ để xem; đơn cần xử lý nằm ở <Link href="/dashboard/online-orders">Đơn hàng Online</Link>{food && <> và <Link href="/dashboard/table-orders">Đơn tại bàn</Link></>}.</p></header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
      {orderLoadError && <p className="order-error" role="alert">Chưa tải được danh sách đơn. Hãy kiểm tra quyền Supabase và chạy các migration cần thiết, gồm migration 020 cho yêu cầu hủy đơn.</p>}
      {details.refundsError && <p className="order-error" role="alert">Chưa tải được thông tin hoàn tiền. Hãy kiểm tra migration <code>202611160011_order_refunds.sql</code> trong Supabase rồi tải lại trang.</p>}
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
          <div><h2>Danh sách đơn hàng</h2><p>Bấm vào đơn để xem chi tiết và lịch sử xử lý</p></div>
          <div className="merchant-order-export"><span>{totalOrders} đơn</span>{!filters.error && <><a className="merchant-order-excel" href={`/dashboard/orders/export?${exportQuery}`}><span aria-hidden="true">↓</span> Xuất Excel</a><PrintOrdersButton href={`/dashboard/orders/print?${exportQuery}`} /></>}</div>
        </div>
        <div className="admin-table-scroll">
          <table className={food ? "admin-data-table food-order-table" : "admin-data-table"}>
            <thead>{food ? <tr>{["Mã đơn","Khách hàng","Món","Giao nhận","Tổng tiền","Trạng thái","Chi tiết"].map(label=><th key={label}>{label}</th>)}</tr> : <tr><th>Mã đơn</th><th>Khách hàng</th><th>Sản phẩm</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thanh toán</th><th>Thời gian đặt</th><th>Chi tiết</th></tr>}</thead>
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
