import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import OverviewRevenue, { type RevenueSearchParams } from "@/components/dashboard/overview-revenue";
import { loadStoreCategoryOptions, storeCategoryChoices } from "@/lib/mvp-store-categories";
import { featureEnabled } from "@/lib/mvp-features";
import { getStoreBannerUrls } from "@/lib/store-appearance";
import ReadyChecklist, { type ReadyChecklistState } from "./ready-checklist";
import PlanUsage from "./plan-usage";
import MerchantInsights, { type MerchantInsights as MerchantInsightsData } from "./merchant-insights";
import PaymentSplitCard from "./payment-split-card";
import type { PaymentSplit } from "@/lib/payment-split";
import OperationsOverviewCards, { loadOperationsOverview, stockTasks } from "./operations-overview";
import { getMerchantPlanStatus, getMerchantTrial, getStorePlanUsage } from "@/lib/merchant-billing";
import PlanExpiryBanner, { planEndsWithin } from "./plan-expiry-banner";
import StoreOnboarding from "./store-onboarding";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { dashboardMessages, formatPrice, orderStatusLabels, requireDashboardPage } from "./data";
import Toast from "@/components/ui/toast";
import { periodLabel, periodQuery, previousPeriod, readPeriod } from "@/lib/finance";
import { PeriodFilter } from "./finance/finance-ui";
import { groupDailyOrders } from "./overview-period";
import "./finance/finance.css";
import { toastVariantForMessage } from "@/lib/toast";
import "./merchant-overview.css";
import "./overview-page.css";

/** "Now" figures of get_merchant_overview: the task tiles and the first-order check. */
type MerchantOverview = { total_orders: number; new_orders: number; processing_orders: number; low_stock: number };

/** One period (get_merchant_overview_range, 202612270003); current and previous are the cards. */
type PeriodCards = { orders: number; completed_orders: number; customers: number; new_customers: number; items_sold: number };
type PeriodOverview = {
  days: number; current: PeriodCards; previous: PeriodCards; statuses: Record<string, number>;
  daily_orders: { day: string; total: number }[];
  top_revenue_products: { product_name: string; quantity: number; revenue: number }[];
  top_customers: { customer_name: string; order_count: number }[];
};

const changeFormat = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });

/** A card of the period with its change from the previous one (no change shown from zero). */
function PeriodKpi({ tone, label, value, previous, note }: { tone: string; label: string; value: number | null; previous: number | null; note: string }) {
  const change = value !== null && previous !== null && previous > 0 ? (value - previous) / previous : null;
  return (
    <article className={`mo-kpi is-${tone}`}>
      <span>{label}</span>
      <strong>{value === null ? "—" : value.toLocaleString("vi-VN")}</strong>
      <small>
        {change !== null && <b className="mo-kpi-change" data-tone={change === 0 ? "neutral" : change > 0 ? "positive" : "negative"}>{changeFormat.format(change)}</b>}
        {value === null ? "Chưa tải được số liệu" : previous === null ? note : `${note} · kỳ trước ${previous.toLocaleString("vi-VN")}`}
      </small>
    </article>
  );
}

export const metadata: Metadata = { title: "Tổng quan cửa hàng | GrowDesk" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<RevenueSearchParams & { message?: string; period?: string; from?: string; to?: string }> }) {
  const [{ supabase, store, membership }, query] = await Promise.all([requireDashboardPage("/dashboard"), searchParams]);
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

  // One period for every dated section (default the last 7 days); tasks, stock and the latest orders stay "now".
  await connection(); // the period and the greeting read the clock: render per request.
  const period = readPeriod(query, new Date(), "7d");
  const before = previousPeriod(period);
  const label = periodLabel(period);
  const rangeArgs = { p_store_id: store.id, p_from: period.from, p_to: period.to };
  const pageQuery = periodQuery(period);
  const owner = membership?.role === "owner";

  // Started first, so the revenue block (which runs its own queries) loads alongside the page's queries
  // instead of after them. Promise.resolve runs each query once, however many places wait for it.
  const periodRequest = Promise.resolve(supabase.rpc("get_merchant_overview_range", rangeArgs));
  const paymentSplitRequest = Promise.resolve(supabase.rpc("get_merchant_payment_split_range", rangeArgs));
  const planUsageRequest = getStorePlanUsage(supabase, store.id).then(async (usage) => usage
    ? { usage, name: (await supabase.from("service_plans").select("name").eq("code", usage.plan_code).maybeSingle()).data?.name ?? null }
    : null);
  const revenueBlock = OverviewRevenue({
    supabase, storeId: store.id, query, path: "/dashboard",
    range: {
      from: period.from, to: period.to, label, query: pageQuery,
      statuses: periodRequest.then((result) => result.error ? null : (result.data as PeriodOverview | null)?.statuses ?? null),
    },
    children: Promise.all([paymentSplitRequest, planUsageRequest]).then(([split, plan]) => (
      <>
        <PaymentSplitCard split={split.data as PaymentSplit | null} error={Boolean(split.error)} owner={owner} label={label} />
        {plan && <PlanUsage usage={plan.usage} planName={plan.name ?? plan.usage.plan_code} owner={owner} />}
      </>
    )),
  });

  const [
    { data: planAllowsOrders, error: planStatusError },
    { count: unansweredReviewCount, error: reviewCountError },
    { data: latestOrders, error: latestOrdersError },
    overviewResult,
    { count: activeDishCount },
    { data: orderHoursRow },
    { data: bankTransferRow },
    { data: qrLive },
    { data: locationRow },
    { data: imageRow },
    { count: photoDishCount },
    ownerPlan,
    ownerTrial,
    insightsResult,
    operations,
    periodResult,
  ] = await Promise.all([
    // Whether the plan lets the store take orders; run with the rest instead of before it.
    supabase.rpc("merchant_plan_allows_orders", { target_store: store.id }),
    supabase.from("reviews").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("status", "published").is("owner_reply", null),
    supabase.from("orders").select("id, public_code, customer_name, status, total_vnd, created_at, order_items(product_name_snapshot)").eq("store_id", store.id).order("created_at", { ascending: false }).limit(6),
    supabase.rpc("get_merchant_overview", { p_store_id: store.id }),
    // "Sẵn sàng bán hàng" checklist inputs.
    supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("status", "active"),
    supabase.from("stores").select("order_hours").eq("id", store.id).maybeSingle(),
    supabase.from("store_payment_methods").select("store_id").eq("store_id", store.id).eq("is_enabled", true).maybeSingle(),
    // Customers see the QR option only while SePay confirms payments (migration 202612210002).
    supabase.rpc("store_bank_transfer_available", { target_store: store.id }),
    supabase.rpc("get_store_location_coordinates", { requested_store_id: store.id }).maybeSingle(),
    supabase.from("stores").select("logo_url, banner_url, banner_urls").eq("id", store.id).maybeSingle(),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("status", "active").not("image_url", "is", null),
    // Plan end for the expiry banner; only the owner pays, and legacy stores have no plan rows.
    membership?.role === "owner" ? getMerchantPlanStatus(supabase) : null,
    membership?.role === "owner" ? getMerchantTrial(supabase) : null,
    supabase.rpc("get_merchant_insights_range", rangeArgs),
    // Ingredient stock (now) and profit (the period), for the members their pages are open to.
    loadOperationsOverview(period),
    periodRequest,
  ]);
  const accessUntil = ownerPlan?.status?.access_until ?? null;
  const planMsLeft = planEndsWithin(accessUntil);
  // The paid time ends with the trial when no paid period was bought after it.
  const planIsTrial = Boolean(accessUntil && ownerTrial?.trial_until && Math.abs(new Date(ownerTrial.trial_until).getTime() - new Date(accessUntil).getTime()) < 1000);
  const overview = overviewResult.data as MerchantOverview | null;
  const overviewReady = !overviewResult.error && overview !== null;
  const periodData = periodResult.error ? null : periodResult.data as PeriodOverview | null;
  const count = (value: number | undefined) => value != null ? Number(value).toLocaleString("vi-VN") : "—";
  const money = (value: number | undefined) => value != null ? formatPrice(Number(value)) : "—";
  const orderBars = groupDailyOrders(periodData?.daily_orders ?? []);
  const maxDailyOrders = Math.max(1, ...orderBars.bars.map((item) => item.total));
  const card = (key: keyof PeriodCards) => ({ value: periodData ? Number(periodData.current[key]) : null, previous: periodData ? Number(periodData.previous[key]) : null });
  const checklist: ReadyChecklistState = {
    storeSlug: store.slug,
    approved: store.status === "active",
    hasDishes: (activeDishCount ?? 0) > 0,
    acceptingOrders: store.accepts_orders && planAllowsOrders === true,
    hasOrderHours: orderHoursRow?.order_hours != null,
    hasLocation: (locationRow as { latitude: number | null; longitude: number | null } | null)?.latitude != null,
    hasLogo: Boolean(imageRow?.logo_url),
    hasCover: getStoreBannerUrls(imageRow?.banner_urls, imageRow?.banner_url ?? null).length > 0,
    dishCount: activeDishCount ?? 0,
    photoDishCount: photoDishCount ?? 0,
    hasBankAccount: Boolean(bankTransferRow),
    qrLive: qrLive === true,
    deliveryEnabled: store.delivery_enabled,
  };
  // Owners see the checklist until the store can sell and has received its first order.
  // Without a location the store is missing from the app's nearby lists, so that step counts too.
  const readyToSell = checklist.approved && checklist.hasDishes && checklist.acceptingOrders && checklist.hasLocation;
  const showChecklist = membership?.role === "owner" && (!readyToSell || (overviewReady && Number(overview.total_orders) === 0));

  const acceptingState = store.status !== "active"
    ? { tone: store.status === "suspended" ? "red" : "amber", label: store.status === "suspended" ? "Gian hàng đã tạm dừng" : "Đang chờ duyệt" }
    : planStatusError || planAllowsOrders == null ? { tone: "gray", label: "Chưa xác định trạng thái nhận đơn" }
    : store.accepts_orders && planAllowsOrders ? { tone: "green", label: "Đang nhận đơn" } : { tone: "amber", label: "Đã tạm ngưng nhận đơn" };
  const showLowStock = featureEnabled("retail") || Number(overview?.low_stock ?? 0) > 0;
  const tasks = [
    { key: "new", label: "Đơn chờ xác nhận", value: overviewReady ? Number(overview.new_orders) : null, href: "/dashboard/online-orders", tone: "amber", hint: "Xác nhận để quán bắt đầu làm" },
    { key: "processing", label: "Đơn đang thực hiện", value: overviewReady ? Number(overview.processing_orders) : null, href: "/dashboard/online-orders", tone: "blue", hint: "Đang chuẩn bị hoặc đang giao" },
    ...(showLowStock ? [{ key: "stock", label: "Món sắp hết hàng", value: overviewReady ? Number(overview.low_stock) : null, href: "/dashboard/menu", tone: "red", hint: "Cập nhật số lượng còn lại" }] : []),
    ...stockTasks(operations.stock),
    ...(featureEnabled("reviews") ? [{ key: "reviews", label: "Đánh giá chưa trả lời", value: reviewCountError ? null : unansweredReviewCount ?? 0, href: "/dashboard/reviews", tone: "blue", hint: "Trả lời để khách thấy quán lắng nghe" }] : []),
  ];
  const todayLabel = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" })
    .format(new Date()).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN"));
  const newOrders = overviewReady ? Number(overview.new_orders) : 0;

  return (
    <main className="admin-content merchant-dashboard mo-page">
      <header className="mo-head">
        <div>
          <span className="mo-kicker"><span className="dashboard-live-dot" aria-hidden="true" />{todayLabel}</span>
          <h1>Xin chào, {store.name}</h1>
          <p>
            <span className={`mo-state is-${acceptingState.tone}`}>{acceptingState.label}</span>
            <span className="mo-slug">/{store.slug}</span>
          </p>
        </div>
        <div className="mo-head-actions">
          {store.status === "active" && <a className="mo-button is-ghost" href={"/" + store.slug} target="_blank" rel="noreferrer">Xem website ↗</a>}
          <Link className="mo-button" href="/dashboard/online-orders">
            Xử lý đơn hàng{newOrders > 0 && <span className="mo-button-badge">{newOrders.toLocaleString("vi-VN")}</span>}
          </Link>
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      <div className="mo-period">
        <PeriodFilter period={period} action="/dashboard" />
        <p className="mo-period-note">Số liệu từ <b>{label}</b>, so với {period.days.toLocaleString("vi-VN")} ngày liền trước ({periodLabel(before)}). Việc cần làm, kho và đơn gần đây luôn là hiện tại.</p>
      </div>

      {store.status !== "active" && <p className="dashboard-help approval-note">{store.status === "suspended" ? "Gian hàng đang tạm dừng. Vui lòng liên hệ quản trị nền tảng để được hỗ trợ." : "Gian hàng đang chờ admin nền tảng duyệt trước khi hiển thị công khai."}</p>}
      {(planStatusError || planAllowsOrders == null) && <p className="dashboard-help approval-note" role="alert">Chưa kiểm tra được trạng thái gói dịch vụ. Vui lòng tải lại trang.</p>}
      {planAllowsOrders !== false && accessUntil && planMsLeft !== null && <PlanExpiryBanner accessUntil={accessUntil} msLeft={planMsLeft} isTrial={planIsTrial} />}
      {planAllowsOrders === false && (
        <p className="dashboard-help approval-note">
          Cửa hàng chưa có gói dịch vụ còn hiệu lực nên chưa nhận được đơn mới. Bạn vẫn có thể thiết lập thực đơn và thông tin cửa hàng. {membership?.role === "owner" && <Link className="store-preview-link" href="/merchant-plan">Chọn gói hoặc dùng thử →</Link>}
        </p>
      )}
      {(!overviewReady || !periodData) && <p className="dashboard-help approval-note" role="alert">Chưa tải được thống kê tổng quan. Hãy kiểm tra migration 202612270003_overview_range.sql và tải lại trang.</p>}
      {showChecklist && <ReadyChecklist state={checklist} />}

      <section className="mo-tasks" aria-label="Việc cần làm">
        {tasks.map((task) => {
          const state = task.value === null ? "unknown" : task.value > 0 ? "open" : "done";
          return (
            <Link key={task.key} href={task.href} className={`mo-task tone-${task.tone} is-${state}`}>
              <b>{task.value === null ? "—" : task.value.toLocaleString("vi-VN")}</b>
              <span><strong>{task.label}</strong><small>{state === "unknown" ? "Chưa tải được số liệu" : state === "done" ? "Không có việc chờ" : task.hint}</small></span>
              <i aria-hidden="true">→</i>
            </Link>
          );
        })}
      </section>

      <section className="mo-kpis" aria-label="Khách hàng và đơn trong kỳ">
        <PeriodKpi tone="blue" label="Khách đặt đơn" {...card("customers")} note="Không tính đơn hủy" />
        <PeriodKpi tone="green" label="Khách mới" {...card("new_customers")} note="Lần đầu đặt ở quán" />
        <PeriodKpi tone="violet" label="Món đã bán" {...card("items_sold")} note="Số phần, không tính đơn hủy" />
        <PeriodKpi tone="orange" label="Đơn hoàn tất" {...card("completed_orders")} note={periodData ? `Trên ${count(periodData.current.orders)} đơn đã đặt` : "Theo ngày đặt đơn"} />
      </section>

      <OperationsOverviewCards data={operations} />

      <div className="mo-revenue">
        {revenueBlock}
      </div>

      <div className="mo-grid">
        <section className="mo-card" aria-labelledby="mo-daily-title">
          <header className="mo-card-head"><div><h2 id="mo-daily-title">Đơn hàng theo {orderBars.unit}</h2><p>{label} · theo ngày đặt đơn, mọi trạng thái</p></div></header>
          {!periodData ? <p className="mo-muted">Chưa tải được dữ liệu.</p> : (
            <div className="mo-bars" data-dense={orderBars.bars.length > 7 || undefined} style={{ gridTemplateColumns: `repeat(${Math.max(1, orderBars.bars.length)}, minmax(0, 1fr))` }}>
              {orderBars.bars.map((bar) => (
                <div key={bar.key} title={`${bar.title}: ${count(bar.total)} đơn`}>
                  <b>{count(bar.total)}</b>
                  <span className="mo-bar-track"><span style={{ height: `${Math.max(bar.total ? 4 : 0, bar.total / maxDailyOrders * 100)}%` }} /></span>
                  <small>{bar.label}</small>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="mo-card" aria-labelledby="mo-top-title">
          <header className="mo-card-head"><div><h2 id="mo-top-title">Món bán chạy theo doanh thu</h2><p>{label} · đơn đã thanh toán</p></div><Link href="/dashboard/menu">Thực đơn →</Link></header>
          {!periodData ? <p className="mo-muted">Chưa tải được dữ liệu.</p> : !periodData.top_revenue_products.length ? <p className="mo-muted">Chưa có món trong đơn đã thanh toán trong kỳ này.</p> : (
            <ol className="mo-rank">
              {periodData.top_revenue_products.map((product, index) => {
                const top = Math.max(1, ...periodData.top_revenue_products.map((item) => Number(item.revenue)));
                return (
                  <li key={`${product.product_name}-${index}`}>
                    <span className="mo-rank-no">{index + 1}</span>
                    <div><b>{product.product_name}</b><span className="mo-rank-track" aria-hidden="true"><span style={{ width: `${Number(product.revenue) / top * 100}%` }} /></span><small>{count(product.quantity)} phần</small></div>
                    <strong>{money(product.revenue)}</strong>
                  </li>
                );
              })}
            </ol>
          )}
          <p className="mo-caption">Giá món trong đơn, chưa phân bổ khuyến mãi hoặc phí giao hàng; không trừ hoàn tiền.</p>
        </section>
      </div>

      <MerchantInsights data={insightsResult.data as MerchantInsightsData | null} error={Boolean(insightsResult.error)} label={label} />

      <div className="mo-grid is-wide">
        <section className="mo-card mo-orders" aria-labelledby="recent-orders-title">
          <header className="mo-card-head"><div><h2 id="recent-orders-title">Đơn hàng gần đây</h2><p>6 đơn mới nhất</p></div><Link href="/dashboard/orders">Xem tất cả →</Link></header>
          {latestOrdersError ? <p className="mo-muted" role="alert">Chưa tải được đơn hàng gần đây. Vui lòng tải lại trang.</p>
            : !latestOrders?.length ? <p className="mo-muted">Đơn hàng của khách sẽ xuất hiện ở đây.</p>
            : <ul className="mo-order-list">{latestOrders.map((order) => (
              <li key={order.id}>
                <div className="mo-order-main">
                  <Link href={"/dashboard/orders?q=" + encodeURIComponent(order.public_code) + "&detail=" + order.id}>{order.public_code}</Link>
                  <small>{order.customer_name} · {new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</small>
                  <small className="mo-order-items">{order.order_items.map((item) => item.product_name_snapshot).join(", ") || "—"}</small>
                </div>
                <strong>{formatPrice(order.total_vnd)}</strong>
                <span className={"recent-order-status status-" + order.status}>{orderStatusLabels[order.status] ?? order.status}</span>
              </li>
            ))}</ul>}
        </section>
        <section className="mo-card" aria-labelledby="mo-customers-title">
          <header className="mo-card-head"><div><h2 id="mo-customers-title">Khách đặt nhiều nhất</h2><p>{label} · mỗi số điện thoại là một khách</p></div></header>
          {!periodData ? <p className="mo-muted">Chưa tải được dữ liệu.</p> : !periodData.top_customers.length ? <p className="mo-muted">Chưa có khách đặt đơn trong kỳ này.</p> : (
            <ol className="mo-customers">
              {periodData.top_customers.map((customer, index) => (
                <li key={index}>
                  <span className="mo-avatar" aria-hidden="true">{String(customer.customer_name).trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"}</span>
                  <b>{customer.customer_name}</b>
                  <strong>{count(customer.order_count)} đơn</strong>
                </li>
              ))}
            </ol>
          )}
          <p className="mo-caption">Xếp theo số đơn đã đặt, bao gồm đơn đã hủy.</p>
        </section>
      </div>
    </main>
  );
}
