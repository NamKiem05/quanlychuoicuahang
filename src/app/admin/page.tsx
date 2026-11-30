import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import OverviewRevenue, { type RevenueSearchParams } from "@/components/dashboard/overview-revenue";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { createClient } from "@/lib/supabase/server";
import OrdersToWatch from "./orders-to-watch";
import "./overview-metrics.css";
import { featureEnabled } from "@/lib/mvp-features";
import { loadServicePlans } from "@/lib/merchant-plans";
import { loadCurrentPlanMetrics } from "@/lib/admin/plan-metrics";

export const metadata: Metadata = { title: "Tổng quan quản trị | GrowDesk" };

const statusLabels: Record<string, string> = {
  draft: "Chờ duyệt",
  active: "Đang hoạt động",
  paused: "Tạm dừng",
  suspended: "Đã khóa",
};

export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<RevenueSearchParams> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (isAdmin !== true) {
    const support = await supabase.rpc("has_support_ticket_permission");
    if (support.data === true && !support.error) redirect("/admin/tickets");
    return null;
  }
  const [
    { data: stores, error: storesError },
    { count: pendingReviews, error: pendingReviewsError },
    { count: totalOrders, error: totalOrdersError },
    { count: pendingOrders, error: pendingOrdersError },
    { count: pendingQrPayments, error: pendingQrPaymentsError },
    { count: totalDomains },
    { count: pendingDomains, error: pendingDomainsError },
    { data: metrics, error: metricsError },
    { data: recentPayments, error: recentPaymentsError },
  ] = await Promise.all([
    supabase
      .from("stores")
      .select("id, name, slug, status, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("reviews")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),
    supabase.from("orders").select("id", { count: "exact", head: true }),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("payment_status", "awaiting_payment"),
    supabase.from("store_domains").select("id", { count: "exact", head: true }),
    supabase.from("store_domains").select("id", { count: "exact", head: true }).eq("verification_status", "pending"),
    supabase.rpc("get_admin_overview_metrics"),
    supabase.from("merchant_plan_payments").select("id, plan, paid_at, transfer_code").eq("status", "approved").not("paid_at", "is", null).order("paid_at", { ascending: false }).limit(5),
  ]);

  // Current accounts per catalog plan (any number of plans), computed from payments.
  const planMetrics = await loadCurrentPlanMetrics(supabase, (await loadServicePlans(supabase)).plans);
  const storeRows = stores ?? [];
  const countByStatus = (status: string) => storeRows.filter((store) => store.status === status).length;
  const summary = metrics as { total_users: number; total_revenue: number; month_revenue: number; new_stores: number; basic_count: number; plus_count: number } | null;
  const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
  const formatCount = (value: number | null | undefined) => (value == null ? "—" : value.toLocaleString("vi-VN"));
  const formatDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
  // null = the count could not be loaded; it must never read as "nothing to do".
  const actionItems = [
    { key: "stores", label: "Cửa hàng chờ duyệt", count: storesError ? null : countByStatus("draft"), href: "/admin/stores?status=draft", cta: "Duyệt cửa hàng" },
    { key: "reviews", label: "Đánh giá chờ duyệt", count: pendingReviewsError ? null : pendingReviews ?? 0, href: "/admin/reviews", cta: "Xem đánh giá" },
    { key: "qr", label: "Thanh toán QR chờ xác nhận", count: pendingQrPaymentsError ? null : pendingQrPayments ?? 0, href: "/admin/orders?payment_status=awaiting_payment", cta: "Kiểm tra thanh toán" },
    { key: "domains", label: "Tên miền chờ xác minh", count: pendingDomainsError ? null : pendingDomains ?? 0, href: "/admin/domains", cta: "Xem tên miền" },
  ];
  const openActions = actionItems.filter((item) => item.count === null || item.count > 0);
  const activities = [
    ...storeRows.slice(0, 5).map((store) => ({ id: `store-${store.id}`, time: store.created_at, text: `Cửa hàng ${store.name} đã đăng ký`, href: "/admin/stores" })),
    ...(recentPayments ?? []).filter((payment) => payment.paid_at).map((payment) => ({ id: `payment-${payment.id}`, time: payment.paid_at as string, text: `Đã xác nhận thanh toán ${payment.plan === "plus" ? "gói Nâng cao" : "gói Cơ bản"} · ${payment.transfer_code}`, href: "/admin/plan-payments" })),
  ].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 8);

  return (
    <div className="admin-content admin-overview-page">
      <div className="admin-page-heading">
        <span className="admin-page-heading-icon"><SidebarIcon name="overview" /></span>
        <div>
          <div className="dashboard-kicker">TỔNG QUAN NỀN TẢNG</div>
          <h1 className="admin-page-title">Tổng quan quản trị</h1>
          <p className="dashboard-intro">Theo dõi nhanh tình hình hoạt động của các cửa hàng.</p>
        </div>
      </div>
      {storesError && <p className="admin-error" role="alert">Không đọc được danh sách cửa hàng. Kiểm tra quyền truy cập cơ sở dữ liệu.</p>}

      {metricsError && <p className="admin-error" role="alert">Chưa tải được chỉ số nền tảng. Hãy cập nhật migration 202611180002_admin_overview_metrics.sql.</p>}

      <section className="admin-action-strip" aria-labelledby="admin-action-title">
        <h2 id="admin-action-title">Cần xử lý</h2>
        {openActions.length === 0 ? (
          <p className="admin-action-clear"><span aria-hidden="true">✓</span>Không có việc nào đang chờ.</p>
        ) : (
          <ul>
            {openActions.map((item) => (
              <li key={item.key}>
                <Link href={item.href} className={item.count === null ? "is-unknown" : undefined}>
                  <b>{item.count === null ? "—" : item.count.toLocaleString("vi-VN")}</b>
                  <span>{item.label}</span>
                  <em>{item.count === null ? "Chưa tải được số liệu" : item.cta} →</em>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="admin-stat-grid admin-primary-stat-grid">
        <article className="admin-stat-blue">
          <span><SidebarIcon name="accounts" /></span>
          <div><small>NGƯỜI DÙNG</small><b>{formatCount(summary?.total_users)}</b>
            <em>{planMetrics.error ? "Chưa tải được số liệu" : planMetrics.metrics.length ? `Đang dùng gói: ${planMetrics.metrics.map((metric) => `${metric.name} ${formatCount(metric.subscribers)}${metric.trials ? ` (+${formatCount(metric.trials)} dùng thử)` : ""}`).join(" · ")}` : "Chưa có tài khoản nào đang dùng gói"}</em></div>
        </article>
        <article className="admin-stat-green">
          <span><SidebarIcon name="payment" /></span>
          <div><small>DOANH THU GÓI DỊCH VỤ</small><b>{summary ? money.format(summary.total_revenue) : "—"}</b>
            <em>{summary ? `Tháng này: ${money.format(summary.month_revenue)}` : "Chưa tải được số liệu"}</em></div>
        </article>
        <article className="admin-stat-purple">
          <span><SidebarIcon name="store" /></span>
          <div><small>CỬA HÀNG</small><b>{storesError ? "—" : formatCount(storeRows.length)}</b>
            <em>{storesError ? "Chưa tải được số liệu" : `${formatCount(countByStatus("active"))} đang hoạt động${summary ? ` · +${formatCount(summary.new_stores)} tháng này` : ""}`}</em></div>
        </article>
        <article className="admin-stat-orange">
          <span><SidebarIcon name="orders" /></span>
          <div><small>ĐƠN HÀNG</small><b>{totalOrdersError ? "—" : formatCount(totalOrders)}</b>
            <em>{pendingOrdersError ? "Chưa tải được số đơn chờ" : `${formatCount(pendingOrders)} chờ cửa hàng xác nhận`}</em></div>
        </article>
      </div>

      <OverviewRevenue supabase={supabase} query={query} path="/admin" />
      <section className="admin-overview-extra" aria-labelledby="recent-activity-title">
        <div><h2 id="recent-activity-title">Hoạt động gần đây</h2><p>Cửa hàng đăng ký và thanh toán gói được xác nhận gần đây</p></div>
        {recentPaymentsError && <p className="admin-error" role="alert">Chưa tải được hoạt động thanh toán gói.</p>}
        {activities.length ? <ul className="admin-activity-list">{activities.map((activity) => <li key={activity.id}><Link href={activity.href}>{activity.text}</Link><time dateTime={activity.time}>{formatDate.format(new Date(activity.time))}</time></li>)}</ul> : <p>Chưa có hoạt động gần đây.</p>}
      </section>
      <OrdersToWatch supabase={supabase} stores={storeRows} />

      <div className="admin-overview-panels">
        <section className="admin-store-list admin-overview-recent">
          <div className="admin-list-heading">
            <div><h2>Cửa hàng mới nhất</h2><p>Các gian hàng vừa tham gia nền tảng</p></div>
            <Link href="/admin/stores">Xem tất cả <span>→</span></Link>
          </div>
          {storeRows.slice(0, 5).map((store) => (
            <article className="admin-overview-store-row" key={store.id}>
              <div><Link href={`/admin/stores/${store.id}`}><b>{store.name}</b></Link><span>/{store.slug}</span></div>
              <span className={`status-badge status-${store.status}`}>{statusLabels[store.status] ?? store.status}</span>
            </article>
          ))}
          {!storeRows.length && <div className="admin-empty"><span>✳</span><b>Chưa có cửa hàng nào</b><p>Cửa hàng mới sẽ xuất hiện tại đây sau khi chủ quán đăng ký.</p></div>}
        </section>

        <section className="admin-store-list admin-overview-health">
          <div className="admin-list-heading"><div><h2>Tình trạng cửa hàng</h2><p>Phân bố theo trạng thái hiện tại</p></div></div>
          {[
            { label: "Đang hoạt động", status: "active", color: "blue" },
            { label: "Chờ duyệt", status: "draft", color: "orange" },
            { label: "Tạm dừng", status: "paused", color: "gray" },
            { label: "Đã khóa", status: "suspended", color: "red" },
          ].map(({ label, status, color }) => {
            const count = countByStatus(status);
            const width = storeRows.length ? Math.round((count / storeRows.length) * 100) : 0;
            return <div className="admin-store-status-row" key={status}>
              <div><span className={`admin-status-dot ${color}`} /><span>{label}</span><b>{count}</b></div>
              <div className="admin-store-status-track"><span className={color} style={{ width: `${width}%` }} /></div>
            </div>;
          })}
          {featureEnabled("customDomains") && <div className="admin-health-footer"><span>{totalDomains ?? 0} tên miền đã đăng ký</span><Link href="/admin/domains">Quản lý tên miền →</Link></div>}
        </section>
      </div>
    </div>
  );
}
