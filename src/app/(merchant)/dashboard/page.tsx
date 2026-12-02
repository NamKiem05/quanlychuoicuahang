import type { Metadata } from "next";
import Link from "next/link";
import OverviewRevenue, { type RevenueSearchParams } from "@/components/dashboard/overview-revenue";
import { loadStoreCategoryOptions, storeCategoryChoices } from "@/lib/mvp-store-categories";
import { featureEnabled } from "@/lib/mvp-features";
import ReadyChecklist, { type ReadyChecklistState } from "./ready-checklist";
import PlanUsage from "./plan-usage";
import MerchantInsights, { type MerchantInsights as MerchantInsightsData } from "./merchant-insights";
import { getMerchantPlanStatus, getMerchantTrial, getStorePlanUsage } from "@/lib/merchant-billing";
import PlanExpiryBanner, { planEndsWithin } from "./plan-expiry-banner";
import StoreOnboarding from "./store-onboarding";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { dashboardMessages, formatPrice, getMerchantContext, orderStatusLabels } from "./data";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import "./merchant-overview.css";

type MerchantOverview = {
  revenue_today: number; revenue_month: number; revenue_year: number;
  total_orders: number; new_orders: number; processing_orders: number; completed_orders: number; cancelled_orders: number;
  total_customers: number; new_customers_month: number; low_stock: number;
  daily_orders: { day: string; total: number }[];
  top_revenue_products: { product_name: string; quantity: number; revenue: number }[];
  top_customers: { customer_name: string; order_count: number }[];
};

export const metadata: Metadata = { title: "Tổng quan cửa hàng | GrowDesk" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<RevenueSearchParams & { message?: string }> }) {
  const [{ supabase, store, membership }, query] = await Promise.all([getMerchantContext(), searchParams]);
  const message = query.message ? dashboardMessages[query.message] : undefined;

  if (!store) {
    // MVP: only food & drink categories are offered; a failed lookup shows the load error instead of all categories.
    const [{ options }, { settings }] = await Promise.all([loadStoreCategoryOptions(supabase), getPlatformSettings()]);
    return (
      <>
        <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />
        <StoreOnboarding platformName={(settings ?? defaultPlatformSettings).platform_name} faviconUrl={settings?.favicon_url ?? null} categories={options ? storeCategoryChoices(options) : null} animate={!query.message} />
      </>
    );
  }

  const { data: planAllowsOrders, error: planStatusError } = await supabase.rpc("merchant_plan_allows_orders", { target_store: store.id });

  const [
    { count: pendingReviewCount, error: reviewCountError },
    { data: latestOrders, error: latestOrdersError },
    overviewResult,
    { count: activeDishCount },
    { data: orderHoursRow },
    { data: bankTransferRow },
    planUsage,
    ownerPlan,
    ownerTrial,
    insightsResult,
  ] = await Promise.all([
    supabase.from("reviews").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("status", "pending"),
    supabase.from("orders").select("id, public_code, customer_name, status, total_vnd, created_at, order_items(product_name_snapshot)").eq("store_id", store.id).order("created_at", { ascending: false }).limit(6),
    supabase.rpc("get_merchant_overview", { p_store_id: store.id }),
    // "Sẵn sàng bán hàng" checklist inputs.
    supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("status", "active"),
    supabase.from("stores").select("order_hours").eq("id", store.id).maybeSingle(),
    supabase.from("store_payment_methods").select("store_id").eq("store_id", store.id).eq("is_enabled", true).maybeSingle(),
    getStorePlanUsage(supabase, store.id),
    // Plan end for the expiry banner; only the owner pays, and legacy stores have no plan rows.
    membership?.role === "owner" ? getMerchantPlanStatus(supabase) : null,
    membership?.role === "owner" ? getMerchantTrial(supabase) : null,
    supabase.rpc("get_merchant_insights", { p_store_id: store.id }),
  ]);
  const accessUntil = ownerPlan?.status?.access_until ?? null;
  const planMsLeft = planEndsWithin(accessUntil);
  // The paid time ends with the trial when no paid period was bought after it.
  const planIsTrial = Boolean(accessUntil && ownerTrial?.trial_until && Math.abs(new Date(ownerTrial.trial_until).getTime() - new Date(accessUntil).getTime()) < 1000);
  const overview = overviewResult.data as MerchantOverview | null;
  const overviewReady = !overviewResult.error && overview !== null;
  const count = (value: number | undefined) => overviewReady && value != null ? Number(value).toLocaleString("vi-VN") : "—";
  const money = (value: number | undefined) => overviewReady && value != null ? formatPrice(Number(value)) : "—";
  const maxDailyOrders = Math.max(1, ...(overview?.daily_orders ?? []).map((item) => Number(item.total)));
  const planUsageName = planUsage ? (await supabase.from("service_plans").select("name").eq("code", planUsage.plan_code).maybeSingle()).data?.name : null;
  const checklist: ReadyChecklistState = {
    storeSlug: store.slug,
    approved: store.status === "active",
    hasDishes: (activeDishCount ?? 0) > 0,
    acceptingOrders: store.accepts_orders && planAllowsOrders === true,
    hasOrderHours: orderHoursRow?.order_hours != null,
    hasBankTransfer: Boolean(bankTransferRow),
    deliveryEnabled: store.delivery_enabled,
  };
  // Owners see the checklist until the store can sell and has received its first order.
  const readyToSell = checklist.approved && checklist.hasDishes && checklist.acceptingOrders;
  const showChecklist = membership?.role === "owner" && (!readyToSell || (overviewReady && Number(overview.total_orders) === 0));

  return (
    <main className="admin-content merchant-dashboard">
      <div className="admin-page-heading merchant-dashboard-heading">
        <span className="admin-page-heading-icon" aria-hidden="true">▦</span>
        <div className="merchant-dashboard-heading-copy">
          <div className="dashboard-kicker"><span className="dashboard-live-dot" /> TỔNG QUAN CỬA HÀNG</div>
          <h1 className="admin-page-title">Xin chào, {store.name}</h1>
          <p className="dashboard-intro">Cùng xem nhanh tình hình hoạt động của cửa hàng hôm nay.</p>
        </div>
        <Link className="merchant-heading-action" href="/dashboard/online-orders">Xử lý đơn hàng <span>→</span></Link>
      </div>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <section className="merchant-store-banner">
        <div className="merchant-store-banner-copy">
          <span className="merchant-banner-label">GIAN HÀNG CỦA BẠN</span>
          <b>{store.name}</b>
          <span className="merchant-store-url">/{store.slug}</span>
        </div>
        <div className="merchant-store-banner-actions">
          <span className={"status-badge status-" + store.status}>{store.status === "active" ? (planStatusError || planAllowsOrders == null ? "Chưa xác định trạng thái nhận đơn" : store.accepts_orders && planAllowsOrders ? "Đang nhận đơn" : "Đã tạm ngưng nhận đơn") : store.status === "suspended" ? "Đã tạm dừng" : "Chờ duyệt"}</span>
          {store.status === "active" && <a className="store-preview-link" href={"/" + store.slug}>Xem website ↗</a>}
        </div>
        <span className="merchant-store-banner-art" aria-hidden="true">✳</span>
      </section>
      {store.status !== "active" && <p className="dashboard-help approval-note">{store.status === "suspended" ? "Gian hàng đang tạm dừng. Vui lòng liên hệ quản trị nền tảng để được hỗ trợ." : "Gian hàng đang chờ admin nền tảng duyệt trước khi hiển thị công khai."}</p>}
      {(planStatusError || planAllowsOrders == null) && <p className="dashboard-help approval-note" role="alert">Chưa kiểm tra được trạng thái gói dịch vụ. Vui lòng tải lại trang.</p>}
      {planAllowsOrders !== false && accessUntil && planMsLeft !== null && <PlanExpiryBanner accessUntil={accessUntil} msLeft={planMsLeft} isTrial={planIsTrial} />}
      {planAllowsOrders === false && (
        <p className="dashboard-help approval-note">
          Cửa hàng chưa có gói dịch vụ còn hiệu lực nên chưa nhận được đơn mới. Bạn vẫn có thể thiết lập thực đơn và thông tin cửa hàng. {membership?.role === "owner" && <Link className="store-preview-link" href="/merchant-plan">Chọn gói hoặc dùng thử →</Link>}
        </p>
      )}
      {showChecklist && <ReadyChecklist state={checklist} />}
      {planUsage && <PlanUsage usage={planUsage} planName={planUsageName ?? planUsage.plan_code} owner={membership?.role === "owner"} />}

      {!overviewReady && <p className="dashboard-help approval-note" role="alert">Chưa tải được thống kê tổng quan. Hãy kiểm tra migration 202611180017_merchant_overview.sql và tải lại trang.</p>}
      <section className="merchant-overview-section" aria-labelledby="merchant-business-title">
        <div className="merchant-section-heading"><div><span>HIỆU QUẢ KINH DOANH</span><h2 id="merchant-business-title">Tổng quan bán hàng</h2></div><small>Giờ Việt Nam · cập nhật khi tải trang</small></div>
        <div className="merchant-overview-metrics">
          <article className="merchant-overview-money"><span>Doanh thu hôm nay</span><strong>{money(overview?.revenue_today)}</strong><small>Đơn đã thanh toán</small></article>
          <article className="merchant-overview-money"><span>Doanh thu tháng này</span><strong>{money(overview?.revenue_month)}</strong><small>Từ đầu tháng đến hôm nay</small></article>
          <article className="merchant-overview-money"><span>Doanh thu năm nay</span><strong>{money(overview?.revenue_year)}</strong><small>Từ đầu năm đến hôm nay</small></article>
          <article><span>Tổng đơn hàng</span><strong>{count(overview?.total_orders)}</strong><small>Tất cả trạng thái</small></article>
        </div>
      </section>

      <OverviewRevenue supabase={supabase} storeId={store.id} query={query} path="/dashboard">
        <section className="merchant-overview-panel"><div className="merchant-overview-panel-heading"><div><span>7 NGÀY GẦN NHẤT</span><h2>Biểu đồ đơn hàng</h2></div></div>
          {!overviewReady ? <p className="merchant-overview-empty">Chưa tải được dữ liệu.</p> : <div className="merchant-order-chart">{overview?.daily_orders.map((day) => <div key={day.day}><strong>{count(day.total)}</strong><span className="merchant-order-bar-track"><span style={{ height: `${Number(day.total) / maxDailyOrders * 100}%` }} /></span><small>{day.day.slice(8, 10)}/{day.day.slice(5, 7)}</small></div>)}</div>}
          <p className="merchant-overview-caption">Tính theo ngày đặt đơn, bao gồm mọi trạng thái.</p>
        </section>
        <section className="merchant-overview-panel"><div className="merchant-overview-panel-heading"><div><span>ĐƠN ĐÃ THANH TOÁN</span><h2>Top sản phẩm doanh thu cao</h2></div></div>
          {!overviewReady ? <p className="merchant-overview-empty">Chưa tải được dữ liệu.</p> : !overview?.top_revenue_products.length ? <p className="merchant-overview-empty">Chưa có sản phẩm trong đơn đã thanh toán.</p> : <ol className="merchant-overview-ranking">{overview.top_revenue_products.map((product, index) => <li key={`${product.product_name}-${index}`}><span>{index + 1}</span><div><b>{product.product_name}</b><small>{count(product.quantity)} sản phẩm</small></div><strong>{money(product.revenue)}</strong></li>)}</ol>}
          <p className="merchant-overview-caption">Tính giá sản phẩm trong đơn, chưa phân bổ khuyến mãi hoặc phí giao hàng; không trừ hoàn tiền.</p>
        </section>
      </OverviewRevenue>

      <MerchantInsights data={insightsResult.data as MerchantInsightsData | null} error={Boolean(insightsResult.error)} />

      <div className="merchant-overview-panels">
        <section className="merchant-overview-panel"><div className="merchant-overview-panel-heading"><div><span>CẦN CHÚ Ý</span><h2>Thông báo cần xử lý</h2></div></div>
          <div className="merchant-overview-alerts"><Link href="/dashboard/online-orders"><span>Đơn chờ xác nhận</span><b>{count(overview?.new_orders)} →</b></Link><Link href="/dashboard/menu"><span>Sản phẩm sắp hết hàng</span><b>{count(overview?.low_stock)} →</b></Link>{featureEnabled("reviews") && <Link href="/dashboard/reviews"><span>Đánh giá chờ duyệt</span><b>{reviewCountError ? "—" : pendingReviewCount ?? 0} →</b></Link>}</div>
        </section>
        <section className="merchant-overview-panel"><div className="merchant-overview-panel-heading"><div><span>KHÁCH HÀNG</span><h2>Khách mua nhiều</h2></div></div>
          {!overviewReady ? <p className="merchant-overview-empty">Chưa tải được dữ liệu.</p> : !overview?.top_customers.length ? <p className="merchant-overview-empty">Chưa có khách hàng đặt đơn.</p> : <ol className="merchant-overview-ranking">{overview.top_customers.map((customer, index) => <li key={index}><span>{index + 1}</span><div><b>{customer.customer_name}</b><small>Khách đã đặt hàng</small></div><strong>{count(customer.order_count)} đơn</strong></li>)}</ol>}
          <p className="merchant-overview-caption">Xếp theo số đơn đã đặt, bao gồm đơn hủy; mỗi số điện thoại được tính là một khách.</p>
        </section>
      </div>

      <section className="admin-store-list merchant-recent-orders">
        <div className="admin-list-heading">
          <h2 id="recent-orders-title">Đơn hàng gần đây</h2>
          <Link href="/dashboard/orders">Xem tất cả →</Link>
        </div>
        {!!latestOrders?.length && <div className="recent-orders-scroll">
          <table aria-labelledby="recent-orders-title">
            <thead><tr>{["Mã đơn", "Khách hàng", "Sản phẩm", "Tổng tiền", "Trạng thái"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{latestOrders.map(order => <tr key={order.id}>
              <td><Link href={"/dashboard/orders?q=" + encodeURIComponent(order.public_code) + "&detail=" + order.id}>{order.public_code}</Link></td>
              <td>{order.customer_name}</td>
              <td>{order.order_items.map(item => item.product_name_snapshot).join(", ") || "—"}</td>
              <td><strong>{formatPrice(order.total_vnd)}</strong></td>
              <td><span className={"recent-order-status status-" + order.status}>{orderStatusLabels[order.status] ?? order.status}</span></td>
            </tr>)}</tbody>
          </table>
        </div>}
        {latestOrdersError ? <div className="admin-empty" role="alert"><b>Chưa tải được đơn hàng gần đây</b><p>Vui lòng tải lại trang để thử lại.</p></div> : !latestOrders?.length && <div className="admin-empty"><span>↗</span><b>Chưa có đơn hàng</b><p>Đơn hàng của khách sẽ xuất hiện ở đây.</p></div>}
      </section>
    </main>
  );
}
