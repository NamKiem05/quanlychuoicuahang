import { expiringPlanDays, expiringPlanOwners } from "@/lib/admin/expiring-plans";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import OverviewRevenue, { type RevenueSearchParams } from "@/components/dashboard/overview-revenue";
import SidebarIcon, { type SidebarIconName } from "@/components/ui/sidebar-icon";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { myPlatformPermissions } from "@/lib/platform-account";
import { homeFor } from "@/lib/platform-permissions";
import { featureEnabled } from "@/lib/mvp-features";
import { loadServicePlans, planByCode } from "@/lib/merchant-plans";
import { loadCurrentPlanMetrics } from "@/lib/admin/plan-metrics";
import OrdersToWatch from "./orders-to-watch";
import "./overview-metrics.css";

export const metadata: Metadata = { title: "Tổng quan quản trị | GrowDesk" };

const storeStatuses = [
  { status: "active", label: "Đang hoạt động", tone: "green" },
  { status: "draft", label: "Chờ duyệt", tone: "amber" },
  { status: "paused", label: "Tạm dừng", tone: "gray" },
  { status: "suspended", label: "Đã khóa", tone: "red" },
] as const;
const statusLabels: Record<string, string> = Object.fromEntries(storeStatuses.map(({ status, label }) => [status, label]));

type CountResult = { count: number | null; error: { code?: string } | null };
/** Sources added by later migrations: when the object is not there yet the item is hidden, not "unknown". */
const missingObject = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42501"]);
function optionalCount(result: CountResult) {
  if (!result.error) return result.count ?? 0;
  return result.error.code && missingObject.has(result.error.code) ? undefined : null;
}

const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const count = (value: number | null | undefined) => (value == null ? "—" : value.toLocaleString("vi-VN"));
const timeFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const todayFormat = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });

/** Per-request page (connection() above): read the clock once for every relative time. */
function currentTime() { return Date.now(); }

function relativeTime(value: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60_000));
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} giờ trước`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)} ngày trước`;
  return timeFormat.format(new Date(value));
}

export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<RevenueSearchParams> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (isAdmin !== true) {
    // The overview shows platform-wide money figures: staff land on the first page of their role.
    const home = homeFor(await myPlatformPermissions(supabase));
    if (home && home !== "/admin") redirect(home);
    return null;
  }
  const reviewsOn = featureEnabled("reviews");
  const domainsOn = featureEnabled("customDomains");
  const skipped = Promise.resolve({ count: 0, error: null });
  const [
    { data: stores, error: storesError },
    { count: totalOrders, error: totalOrdersError },
    { count: pendingOrders, error: pendingOrdersError },
    pendingQr,
    pendingReviews,
    pendingDomains,
    openTickets,
    openIncidents,
    reviewQueue,
    { data: metrics, error: metricsError },
    { data: recentPayments, error: recentPaymentsError },
    servicePlans,
    expiringOwners,
    billingOwners,
  ] = await Promise.all([
    supabase.from("stores").select("id, name, slug, status, logo_url, created_at").order("created_at", { ascending: false }),
    supabase.from("orders").select("id", { count: "exact", head: true }),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("payment_status", "awaiting_payment"),
    reviewsOn ? supabase.from("reviews").select("id", { count: "exact", head: true }).eq("report_status", "pending") : skipped,
    domainsOn ? supabase.from("store_domains").select("id", { count: "exact", head: true }).eq("verification_status", "pending") : skipped,
    supabase.from("support_tickets").select("id", { count: "exact", head: true }).in("status", ["open", "in_progress"]),
    supabase.from("monitor_incidents").select("id", { count: "exact", head: true }).neq("status", "resolved"),
    supabase.rpc("admin_plan_review_queue"),
    supabase.rpc("get_admin_overview_metrics"),
    supabase.from("merchant_plan_payments").select("id, plan, paid_at, transfer_code, amount_vnd")
      .eq("status", "approved").not("paid_at", "is", null).order("paid_at", { ascending: false }).limit(6),
    loadServicePlans(supabase),
    expiringPlanOwners(supabase),
    // billing_owner_id is not readable with a user session (202611180035); this page is admin-only (checked above).
    createAdminClient().from("stores").select("id, billing_owner_id"),
  ]);
  // Current accounts per catalog plan (any number of plans), computed from payments.
  const planMetrics = await loadCurrentPlanMetrics(supabase, servicePlans.plans);

  const now = currentTime();
  const storeRows = stores ?? [];
  const byStatus = (status: string) => storeRows.filter((store) => store.status === status).length;
  const summary = metrics as { total_users: number; total_revenue: number; month_revenue: number; new_stores: number } | null;
  const reviewQueueCount = reviewQueue.error
    ? (reviewQueue.error.code && missingObject.has(reviewQueue.error.code) ? undefined : null)
    : Array.isArray(reviewQueue.data) ? reviewQueue.data.length : 0;

  // null = the count could not be loaded; it must never read as "nothing to do".
  type Task = { key: string; label: string; count: number | null | undefined; href: string; tone: string; icon: SidebarIconName };
  const tasks = ([
    { key: "money", label: "Tiền cần đối soát", count: reviewQueueCount, href: "/admin/plan-payments", tone: "red", icon: "payment" },
    { key: "stores", label: "Cửa hàng chờ duyệt", count: storesError ? null : byStatus("draft"), href: "/admin/stores?status=draft", tone: "amber", icon: "store" },
    { key: "expiring", label: `Gói hết hạn trong ${expiringPlanDays} ngày`, count: expiringOwners === null || billingOwners.error ? null : (billingOwners.data ?? []).filter((store) => store.billing_owner_id && expiringOwners.has(store.billing_owner_id)).length, href: `/admin/subscriptions?expiring=${expiringPlanDays}`, tone: "amber", icon: "calendar" },
    { key: "tickets", label: "Ticket hỗ trợ đang mở", count: optionalCount(openTickets), href: "/admin/tickets", tone: "blue", icon: "support" },
    { key: "incidents", label: "Sự cố hệ thống chưa xử lý", count: optionalCount(openIncidents), href: "/admin/monitoring/alerts", tone: "red", icon: "pulse" },
    { key: "qr", label: "Đơn chờ thanh toán QR", count: optionalCount(pendingQr), href: "/admin/orders?payment_status=awaiting_payment", tone: "amber", icon: "qr" },
    ...(reviewsOn ? [{ key: "reviews", label: "Đánh giá bị báo cáo", count: optionalCount(pendingReviews), href: "/admin/reviews", tone: "amber", icon: "reviews" }] : []),
    ...(domainsOn ? [{ key: "domains", label: "Tên miền chờ xác minh", count: optionalCount(pendingDomains), href: "/admin/domains", tone: "blue", icon: "domains" }] : []),
  ] as Task[]).filter((task): task is Task & { count: number | null } => task.count !== undefined);
  const openTasks = tasks.filter((task) => task.count === null || task.count > 0);

  const planName = (code: string) => planByCode(servicePlans.plans, code)?.name ?? code;
  const activities = [
    ...storeRows.slice(0, 6).map((store) => ({ id: `store-${store.id}`, time: store.created_at as string, kind: "store",
      title: store.name as string, detail: "Cửa hàng mới đăng ký", href: `/admin/stores/${store.id}` })),
    ...(recentPayments ?? []).filter((payment) => payment.paid_at).map((payment) => ({ id: `payment-${payment.id}`, time: payment.paid_at as string, kind: "payment",
      title: `${planName(payment.plan)} · ${money.format(Number(payment.amount_vnd ?? 0))}`, detail: `Thanh toán gói đã xác nhận · ${payment.transfer_code}`, href: "/admin/plan-payments" })),
  ].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 7);
  const subscribed = planMetrics.paidAccounts + planMetrics.trialAccounts;

  return (
    <div className="admin-content ov-page">
      <header className="ov-head">
        <div>
          <span className="ov-kicker">Tổng quan nền tảng</span>
          <h1>Tổng quan quản trị</h1>
          <p>{todayFormat.format(new Date(now)).replace(/^./, (letter) => letter.toLocaleUpperCase("vi-VN"))} · Số liệu cập nhật khi tải trang</p>
        </div>
        <nav className="ov-quick" aria-label="Lối tắt">
          <Link href="/admin/plan-payments"><SidebarIcon name="payment" />Thanh toán gói</Link>
          <Link href="/admin/stores"><SidebarIcon name="store" />Cửa hàng</Link>
          <Link href="/admin/monitoring"><SidebarIcon name="pulse" />Giám sát</Link>
        </nav>
      </header>
      {storesError && <p className="admin-error" role="alert">Không đọc được danh sách cửa hàng. Kiểm tra quyền truy cập cơ sở dữ liệu.</p>}
      {metricsError && <p className="admin-error" role="alert">Chưa tải được chỉ số nền tảng. Hãy cập nhật migration 202611180002_admin_overview_metrics.sql.</p>}

      <section className="ov-kpis" aria-label="Chỉ số chính">
        <article className="ov-kpi is-green">
          <header><span className="ov-kpi-icon"><SidebarIcon name="payment" /></span>Doanh thu tháng này</header>
          <strong>{summary ? money.format(summary.month_revenue) : "—"}</strong>
          <dl>
            <div><dt>Tổng tích lũy</dt><dd>{summary ? money.format(summary.total_revenue) : "—"}</dd></div>
            <div><dt>Doanh thu định kỳ / tháng</dt><dd>{planMetrics.error ? "—" : money.format(planMetrics.totalMrr)}</dd></div>
          </dl>
        </article>
        <article className="ov-kpi is-blue">
          <header><span className="ov-kpi-icon"><SidebarIcon name="store" /></span>Cửa hàng</header>
          <strong>{storesError ? "—" : count(storeRows.length)}</strong>
          <dl>
            <div><dt>Đang hoạt động</dt><dd>{storesError ? "—" : count(byStatus("active"))}</dd></div>
            <div><dt>Mới trong tháng</dt><dd>{summary ? `+${count(summary.new_stores)}` : "—"}</dd></div>
          </dl>
        </article>
        <article className="ov-kpi is-violet">
          <header><span className="ov-kpi-icon"><SidebarIcon name="accounts" /></span>Tài khoản dùng gói</header>
          <strong>{planMetrics.error ? "—" : count(subscribed)}</strong>
          <dl>
            <div><dt>Trả phí · Dùng thử</dt><dd>{planMetrics.error ? "—" : `${count(planMetrics.paidAccounts)} · ${count(planMetrics.trialAccounts)}`}</dd></div>
            <div><dt>Tổng người dùng</dt><dd>{count(summary?.total_users)}</dd></div>
          </dl>
        </article>
        <article className="ov-kpi is-orange">
          <header><span className="ov-kpi-icon"><SidebarIcon name="orders" /></span>Đơn hàng toàn nền tảng</header>
          <strong>{totalOrdersError ? "—" : count(totalOrders)}</strong>
          <dl>
            <div><dt>Chờ cửa hàng xác nhận</dt><dd>{pendingOrdersError ? "—" : count(pendingOrders)}</dd></div>
            <div><dt>Chờ thanh toán QR</dt><dd>{count(optionalCount(pendingQr))}</dd></div>
          </dl>
        </article>
      </section>

      <div className="ov-main">
        <div className="ov-main-chart"><OverviewRevenue supabase={supabase} query={query} path="/admin" /></div>
        <aside className="ov-side">
          <section className="ov-card ov-tasks" aria-labelledby="ov-tasks-title">
            <header className="ov-card-head">
              <div><h2 id="ov-tasks-title">Cần xử lý</h2><p>{openTasks.length ? `${openTasks.length} mục đang chờ bạn` : "Mọi thứ đã được xử lý"}</p></div>
              <span className={`ov-badge ${openTasks.length ? "is-amber" : "is-green"}`}>{openTasks.length ? openTasks.length : "✓"}</span>
            </header>
            <ul>
              {[...openTasks, ...tasks.filter((task) => !openTasks.includes(task))].map((task) => {
                const state = task.count === null ? "unknown" : task.count > 0 ? "open" : "done";
                return (
                  <li key={task.key}>
                    <Link href={task.href} className={`ov-task is-${state} tone-${task.tone}`}>
                      <span className="ov-task-icon"><SidebarIcon name={task.icon} /></span>
                      <span className="ov-task-text"><b>{task.label}</b><small>{state === "unknown" ? "Chưa tải được số liệu" : state === "done" ? "Không có mục nào" : "Bấm để xử lý"}</small></span>
                      <span className="ov-task-count">{state === "unknown" ? "—" : state === "done" ? "✓" : count(task.count)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="ov-card ov-plans" aria-labelledby="ov-plans-title">
            <header className="ov-card-head">
              <div><h2 id="ov-plans-title">Gói đang được dùng</h2><p>Tài khoản có gói còn hiệu lực</p></div>
              <Link href="/admin/subscriptions">Chi tiết →</Link>
            </header>
            {planMetrics.error ? <p className="ov-muted" role="alert">Chưa tải được số liệu gói.</p>
              : planMetrics.metrics.length === 0 ? <p className="ov-muted">Chưa có tài khoản nào đang dùng gói.</p>
              : <ul className="ov-plan-list">{planMetrics.metrics.map((metric) => {
                const total = metric.subscribers + metric.trials;
                return (
                  <li key={metric.code}>
                    <div><b>{metric.name}</b><span>{count(total)} tài khoản</span></div>
                    <div className="ov-plan-track" aria-hidden="true"><span style={{ width: `${subscribed ? Math.max(4, total / subscribed * 100) : 0}%` }} /></div>
                    <small>{count(metric.subscribers)} trả phí{metric.trials ? ` · ${count(metric.trials)} dùng thử` : ""} · {money.format(Math.round(metric.mrr))}/tháng</small>
                  </li>
                );
              })}</ul>}
          </section>
        </aside>
      </div>

      <OrdersToWatch supabase={supabase} stores={storeRows} />

      <div className="ov-bottom">
        <section className="ov-card" aria-labelledby="ov-stores-title">
          <header className="ov-card-head">
            <div><h2 id="ov-stores-title">Cửa hàng mới nhất</h2><p>Các quán vừa tham gia nền tảng</p></div>
            <Link href="/admin/stores">Xem tất cả →</Link>
          </header>
          {storeRows.length ? <ul className="ov-store-list">{storeRows.slice(0, 5).map((store) => (
            <li key={store.id}>
              {store.logo_url
                ? <span className="ov-store-avatar has-logo" aria-hidden="true"><Image src={String(store.logo_url)} width={36} height={36} alt="" unoptimized /></span>
                : <span className="ov-store-avatar" aria-hidden="true">{String(store.name).trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"}</span>}
              <div><Link href={`/admin/stores/${store.id}`}>{store.name}</Link><small>/{store.slug} · {relativeTime(store.created_at, now)}</small></div>
              <span className={`ov-status is-${store.status}`}>{statusLabels[store.status] ?? store.status}</span>
            </li>
          ))}</ul> : <p className="ov-muted">Cửa hàng mới sẽ xuất hiện tại đây sau khi chủ quán đăng ký.</p>}
        </section>

        <section className="ov-card" aria-labelledby="ov-health-title">
          <header className="ov-card-head">
            <div><h2 id="ov-health-title">Tình trạng cửa hàng</h2><p>Phân bố theo trạng thái hiện tại</p></div>
          </header>
          {storesError ? <p className="ov-muted" role="alert">Chưa tải được số liệu.</p> : <>
            <div className="ov-stack" role="img" aria-label={storeStatuses.map(({ status, label }) => `${label} ${byStatus(status)}`).join(", ")}>
              {storeRows.length ? storeStatuses.map(({ status, tone }) => byStatus(status) > 0 && (
                <span key={status} className={`tone-${tone}`} style={{ flexGrow: byStatus(status) }} />
              )) : <span className="tone-empty" />}
            </div>
            <ul className="ov-legend">
              {storeStatuses.map(({ status, label, tone }) => {
                const value = byStatus(status);
                return (
                  <li key={status}>
                    <Link href={`/admin/stores?status=${status}`}>
                      <i className={`tone-${tone}`} aria-hidden="true" />{label}
                      <b>{count(value)}</b>
                      <small>{storeRows.length ? `${Math.round(value / storeRows.length * 100)}%` : "0%"}</small>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>}
        </section>

        <section className="ov-card" aria-labelledby="ov-activity-title">
          <header className="ov-card-head">
            <div><h2 id="ov-activity-title">Hoạt động gần đây</h2><p>Đăng ký cửa hàng và thanh toán gói</p></div>
          </header>
          {recentPaymentsError && <p className="admin-error" role="alert">Chưa tải được hoạt động thanh toán gói.</p>}
          {activities.length ? <ol className="ov-timeline">{activities.map((activity) => (
            <li key={activity.id} className={`is-${activity.kind}`}>
              <span className="ov-timeline-dot" aria-hidden="true"><SidebarIcon name={activity.kind === "store" ? "store" : "payment"} /></span>
              <div><Link href={activity.href}>{activity.title}</Link><small>{activity.detail}</small></div>
              <time dateTime={activity.time} title={timeFormat.format(new Date(activity.time))}>{relativeTime(activity.time, now)}</time>
            </li>
          ))}</ol> : <p className="ov-muted">Chưa có hoạt động gần đây.</p>}
        </section>
      </div>
    </div>
  );
}
