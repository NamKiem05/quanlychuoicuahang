import type { Metadata } from "next";
import type { ReactNode } from "react";
import { connection } from "next/server";
import Link from "next/link";
import OverviewRevenue, { type RevenueSearchParams } from "@/components/dashboard/overview-revenue";
import { loadStoreCategoryOptions, storeCategoryChoices } from "@/lib/mvp-store-categories";
import { getStoreBannerUrls } from "@/lib/store-appearance";
import ReadyChecklist, { type ReadyChecklistState } from "./ready-checklist";
import PlanUsage from "./plan-usage";
import MerchantInsights, { type MerchantInsights as MerchantInsightsData } from "./merchant-insights";
import PaymentSplitCard from "./payment-split-card";
import type { PaymentSplit } from "@/lib/payment-split";
import { loadCostSeries, loadPeriodProfit } from "./operations-overview";
import { getMerchantPlanStatus, getMerchantTrial, getStorePlanUsage } from "@/lib/merchant-billing";
import PlanExpiryBanner, { planEndsWithin } from "./plan-expiry-banner";
import StoreOnboarding from "./store-onboarding";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { dashboardMessages, formatPrice, orderStatusLabels, requireDashboardPage } from "./data";
import StatCard, { StatDelta } from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import { changeRatio, formatPercent, periodLabel, readPeriod } from "@/lib/finance";
import PeriodRangeForm from "./period-range-form";
import { orderUnit } from "./overview-period";
import DailyOrdersChart from "./daily-orders-chart";
import StoreChannels from "./store-channels";
import { toastVariantForMessage } from "@/lib/toast";
import "./merchant-overview.css";
import "./overview-page.css";

/** "Now" figures (get_merchant_tasks, 202612270004): the task tiles and the first-order check. */
type MerchantTasks = { new_orders: number; processing_orders: number; low_stock: number; has_orders: boolean };

/** One period (get_merchant_overview_range, 202612270003); current and previous are the cards. */
type PeriodCards = { orders: number; completed_orders: number; customers: number; new_customers: number; items_sold: number };
type PeriodOverview = {
  days: number; current: PeriodCards; previous: PeriodCards; statuses: Record<string, number>;
  daily_orders: { day: string; total: number }[];
  top_revenue_products: { product_name: string; quantity: number; revenue: number }[];
  top_customers: { customer_name: string; order_count: number }[];
};

/** Badge colours by meaning: waiting for the store, finished, stopped; the steps in between are blue. */
const orderBadges: Record<string, string> = { pending: "ui-badge-warning", completed: "ui-badge-success", cancelled: "ui-badge-danger", rejected: "ui-badge-danger" };

const changeFormat = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });

/** A count of the period with its change from the previous one (no change shown from zero). */
function PeriodStat({ label, value, previous, note }: { label: string; value: number | null; previous: number | null; note: string }) {
  const change = value !== null && previous !== null && previous > 0 ? (value - previous) / previous : null;
  return <StatCard label={label} value={value === null ? "—" : value.toLocaleString("vi-VN")}
    delta={change !== null && previous !== null && <Delta change={change} good="up" before={previous.toLocaleString("vi-VN")} />}
    note={value === null ? "Chưa tải được số liệu" : note} />;
}

/** good says which direction helps the store: "up" for revenue and profit, "down" for expenses, "none" for cost of goods, which simply follows sales. */
type GoodDirection = "up" | "down" | "none";

function Delta({ change, good, before }: { change: number; good: GoodDirection; before: string }) {
  const tone = change === 0 || good === "none" ? "neutral" : (change > 0) === (good === "up") ? "positive" : "negative";
  const text = Math.abs(change) > 9.99 ? "> 999%" : changeFormat.format(Math.abs(change)).replace("+", "");
  return (
    <StatDelta tone={tone} hint={`${change > 0 ? "Tăng" : change < 0 ? "Giảm" : "Không đổi"} so với kỳ trước: ${before}`}>
      {change > 0 ? "▲ " : change < 0 ? "▼ " : ""}{text}
    </StatDelta>
  );
}

/** A money figure, red when it is a loss. */
function Signed({ value }: { value: number }) {
  return <span className={value < 0 ? "mo-loss" : undefined}>{formatPrice(Math.round(value))}</span>;
}

/** A top figure in money (revenue, cost, expenses, net profit), its change and a note. */
function MoneyStat({ label, value, previous, good, note, isKey }: { label: string; value: number; previous: number | undefined; good: GoodDirection; note: ReactNode; isKey?: boolean }) {
  const change = previous === undefined ? null : changeRatio(value, previous);
  return <StatCard label={label} value={formatPrice(Math.round(value))} tone={value < 0 ? "danger" : undefined} note={note} isKey={isKey}
    delta={change !== null && previous !== undefined && <Delta change={change} good={good} before={formatPrice(Math.round(previous))} />} />;
}

/** Quick periods above the finance chart; they set the period of the whole page. */
const chartPresets = [["today", "Hôm nay"], ["7d", "7 ngày qua"], ["30d", "30 ngày qua"], ["this_month", "Tháng này"], ["last_month", "Tháng trước"], ["12m", "12 tháng qua"]] as const;
const chartUnits = { "ngày": "day", "tuần": "week", "tháng": "month" } as const;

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

  // One period for every dated section (default the last 7 days); tasks and the latest orders stay "now".
  await connection(); // the period and the greeting read the clock: render per request.
  const period = readPeriod(query, new Date(), "7d");
  const label = periodLabel(period);
  const rangeArgs = { p_store_id: store.id, p_from: period.from, p_to: period.to };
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
      from: period.from, to: period.to, label, unit: chartUnits[orderUnit(period.days)], costs: loadCostSeries,
      presets: chartPresets.map(([preset, text]) => ({ label: text, href: `/dashboard?period=${preset}`, current: period.preset === preset })),
      custom: { current: period.preset === "custom", form: <PeriodRangeForm from={period.from} to={period.to} today={period.today} /> },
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
    profit,
    periodResult,
  ] = await Promise.all([
    // Whether the plan lets the store take orders; run with the rest instead of before it.
    supabase.rpc("merchant_plan_allows_orders", { target_store: store.id }),
    supabase.from("orders").select("id, public_code, customer_name, status, total_vnd, created_at, order_items(product_name_snapshot)").eq("store_id", store.id).order("created_at", { ascending: false }).limit(6),
    supabase.rpc("get_merchant_tasks", { p_store_id: store.id }),
    // "Sẵn sàng bán hàng" checklist inputs.
    supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("status", "active"),
    supabase.from("stores").select("order_hours, dine_in_enabled, show_in_app").eq("id", store.id).maybeSingle(),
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
    // Null when the viewer cannot see money (staff, or a plan without finance); the customer and order
    // figures are shown instead.
    loadPeriodProfit(period),
    periodRequest,
  ]);
  const accessUntil = ownerPlan?.status?.access_until ?? null;
  const planMsLeft = planEndsWithin(accessUntil);
  // The paid time ends with the trial when no paid period was bought after it.
  const planIsTrial = Boolean(accessUntil && ownerTrial?.trial_until && Math.abs(new Date(ownerTrial.trial_until).getTime() - new Date(accessUntil).getTime()) < 1000);
  const overview = overviewResult.data as MerchantTasks | null;
  const overviewReady = !overviewResult.error && overview !== null;
  const periodData = periodResult.error ? null : periodResult.data as PeriodOverview | null;
  const count = (value: number | undefined) => value != null ? Number(value).toLocaleString("vi-VN") : "—";
  const money = (value: number | undefined) => value != null ? formatPrice(Number(value)) : "—";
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
  const showChecklist = membership?.role === "owner" && (!readyToSell || (overviewReady && !overview.has_orders));

  const acceptingState = store.status !== "active"
    ? { badge: store.status === "suspended" ? "ui-badge-danger" : "ui-badge-warning", label: store.status === "suspended" ? "Gian hàng đã tạm dừng" : "Đang chờ duyệt" }
    : planStatusError || planAllowsOrders == null ? { badge: "", label: "Chưa xác định trạng thái nhận đơn" }
    : store.accepts_orders && planAllowsOrders ? { badge: "ui-badge-success", label: "Đang nhận đơn" }
    : orderHoursRow?.dine_in_enabled && planAllowsOrders ? { badge: "ui-badge-warning", label: "Chỉ nhận đơn tại bàn" } : { badge: "ui-badge-warning", label: "Đã tạm ngưng nhận đơn" };
  const todayLabel = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" })
    .format(new Date()).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN"));
  const newOrders = overviewReady ? Number(overview.new_orders) : 0;

  return (
    <main className="admin-content merchant-dashboard mo-page">
      <header className="ui-page-head">
        <div>
          <h1>Xin chào, {store.name}</h1>
          <p className="ui-page-meta">
            <span className={`ui-badge ${acceptingState.badge}`}>{acceptingState.label}</span>
            <span>{todayLabel}</span>
          </p>
        </div>
        <div className="ui-page-actions">
          <PeriodRangeForm from={period.from} to={period.to} today={period.today} />
          {store.status === "active" && <a className="ui-btn" href={"/" + store.slug} target="_blank" rel="noreferrer">Xem website<span className="sr-only"> (mở thẻ mới)</span></a>}
          <Link className="ui-btn ui-btn-primary" href="/dashboard/online-orders">
            Xử lý đơn hàng{newOrders > 0 && <span className="mo-count">{newOrders.toLocaleString("vi-VN")}</span>}
          </Link>
        </div>
      </header>
      <Toast message={message} variant={query.message ? toastVariantForMessage(query.message) : "success"} />

      {store.status !== "active" && <p className="dashboard-help approval-note">{store.status === "suspended" ? "Gian hàng đang tạm dừng. Vui lòng liên hệ quản trị nền tảng để được hỗ trợ." : "Gian hàng đang chờ admin nền tảng duyệt trước khi hiển thị công khai."}</p>}
      {(planStatusError || planAllowsOrders == null) && <p className="dashboard-help approval-note" role="alert">Chưa kiểm tra được trạng thái gói dịch vụ. Vui lòng tải lại trang.</p>}
      {planAllowsOrders !== false && accessUntil && planMsLeft !== null && <PlanExpiryBanner accessUntil={accessUntil} msLeft={planMsLeft} isTrial={planIsTrial} />}
      {planAllowsOrders === false && (
        <p className="dashboard-help approval-note">
          Cửa hàng chưa có gói dịch vụ còn hiệu lực nên chưa nhận được đơn mới. Bạn vẫn có thể thiết lập thực đơn và thông tin cửa hàng. {membership?.role === "owner" && <Link className="store-preview-link" href="/merchant-plan">Chọn gói hoặc dùng thử →</Link>}
        </p>
      )}
      {(!overviewReady || !periodData) && <p className="dashboard-help approval-note" role="alert">Chưa tải được thống kê tổng quan. Vui lòng tải lại trang; nếu vẫn lỗi, hãy gửi yêu cầu hỗ trợ.</p>}
      {showChecklist && <ReadyChecklist state={checklist} />}

      {orderHoursRow
        ? <StoreChannels storeId={store.id} owner={membership?.role === "owner"} state={{ online: store.accepts_orders, dineIn: orderHoursRow.dine_in_enabled, app: orderHoursRow.show_in_app }} />
        : <p className="dashboard-help approval-note" role="alert">Chưa tải được trạng thái nhận đơn. Vui lòng tải lại trang.</p>}

      {profit == null ? (
        <section className="ui-stats mo-stats" aria-label="Khách hàng và đơn trong kỳ">
          <PeriodStat label="Khách đặt đơn" {...card("customers")} note="Không tính đơn hủy" />
          <PeriodStat label="Khách mới" {...card("new_customers")} note="Lần đầu đặt ở quán" />
          <PeriodStat label="Món đã bán" {...card("items_sold")} note="Số phần, không tính đơn hủy" />
          <PeriodStat label="Đơn hoàn tất" {...card("completed_orders")} note={periodData ? `Trên ${count(periodData.current.orders)} đơn đã đặt` : "Theo ngày đặt đơn"} />
        </section>
      ) : profit.status !== "ok" ? (
        <p className="dashboard-help approval-note" role="alert">Chưa tải được số liệu tài chính. Vui lòng tải lại trang.</p>
      ) : (
        <>
          <section className="ui-stats mo-stats" aria-label="Tài chính trong kỳ">
            <MoneyStat label="Doanh thu" value={profit.figures.revenue} previous={profit.previous?.revenue} good="up" note={`${profit.figures.orders.toLocaleString("vi-VN")} đơn hợp lệ`} />
            <MoneyStat label="Giá vốn hàng bán" value={profit.figures.cost} previous={profit.previous?.cost} good="none" note={<>Lợi nhuận gộp <Signed value={profit.figures.grossProfit} /></>} />
            <MoneyStat label="Chi phí vận hành" value={profit.figures.expenses} previous={profit.previous?.expenses} good="down" note={<Link href="/dashboard/finance/expenses">Ghi chi phí</Link>} />
            <MoneyStat label="Lợi nhuận ròng" value={profit.figures.netProfit} previous={profit.previous?.netProfit} good="up" isKey note={<>Biên {formatPercent(profit.figures.netMargin)}</>} />
          </section>
          {profit.uncosted > 0 && (
            <p className="ui-alert ui-alert-warning mo-stats-note">
              {profit.uncosted.toLocaleString("vi-VN")} phần món đã bán chưa có giá vốn, nên lợi nhuận đang cao hơn thực tế.{" "}
              <Link href="/dashboard/stock/recipes?filter=missing">Ghi công thức cho món</Link>
            </p>
          )}
        </>
      )}

      <div className="mo-revenue">
        {revenueBlock}
      </div>

      <div className="mo-grid">
        <section className="ui-card mo-daily" aria-labelledby="mo-daily-title">
          <header className="ui-card-head"><div><h2 id="mo-daily-title">Đơn hàng theo {orderUnit(period.days)}</h2><p>{label} · theo ngày đặt đơn, mọi trạng thái</p></div></header>
          {!periodData ? <p className="ui-empty">Chưa tải được dữ liệu.</p> : <DailyOrdersChart days={periodData.daily_orders} />}
        </section>
        <section className="ui-card" aria-labelledby="mo-top-title">
          <header className="ui-card-head"><div><h2 id="mo-top-title">Món bán chạy theo doanh thu</h2><p>{label} · đơn đã thanh toán</p></div><Link href="/dashboard/menu">Thực đơn</Link></header>
          {!periodData ? <p className="ui-empty">Chưa tải được dữ liệu.</p> : !periodData.top_revenue_products.length ? <p className="ui-empty">Chưa có món trong đơn đã thanh toán trong kỳ này.</p> : (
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
        <section className="ui-card" aria-labelledby="recent-orders-title">
          <header className="ui-card-head"><div><h2 id="recent-orders-title">Đơn hàng gần đây</h2><p>6 đơn mới nhất</p></div><Link href="/dashboard/orders">Xem tất cả</Link></header>
          {latestOrdersError ? <p className="ui-empty" role="alert">Chưa tải được đơn hàng gần đây. Vui lòng tải lại trang.</p>
            : !latestOrders?.length ? <p className="ui-empty">Đơn hàng của khách sẽ xuất hiện ở đây.</p>
            : <ul className="mo-order-list">{latestOrders.map((order) => (
              <li key={order.id}>
                <div className="mo-order-main">
                  <Link href={"/dashboard/orders?q=" + encodeURIComponent(order.public_code) + "&detail=" + order.id}>{order.public_code}</Link>
                  <small>{order.customer_name} · {new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</small>
                  <small className="mo-order-items">{order.order_items.map((item) => item.product_name_snapshot).join(", ") || "—"}</small>
                </div>
                <strong>{formatPrice(order.total_vnd)}</strong>
                <span className={"ui-badge " + (orderBadges[order.status] ?? "ui-badge-info")}>{orderStatusLabels[order.status] ?? order.status}</span>
              </li>
            ))}</ul>}
        </section>
        <section className="ui-card" aria-labelledby="mo-customers-title">
          <header className="ui-card-head"><div><h2 id="mo-customers-title">Khách đặt nhiều nhất</h2><p>{label} · mỗi số điện thoại là một khách</p></div></header>
          {!periodData ? <p className="ui-empty">Chưa tải được dữ liệu.</p> : !periodData.top_customers.length ? <p className="ui-empty">Chưa có khách đặt đơn trong kỳ này.</p> : (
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
