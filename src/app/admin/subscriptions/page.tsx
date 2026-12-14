import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { loadServicePlans, planByCode } from "@/lib/merchant-plans";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { expiringPlanDays, expiringPlanOwners } from "@/lib/admin/expiring-plans";
import "./subscriptions.css";

export const metadata = { title: "Đăng ký dịch vụ | Quản trị" };
const pageSize = 25;
const dateFormatter = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
function date(value: string | null | undefined) { return value ? dateFormatter.format(new Date(value)) : "—"; }
function isActive(value: string | null | undefined) { return Boolean(value && Date.parse(value) > Date.now()); }

export default async function Subscriptions({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; expiring?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "billing.view");
  // Plan names and prices come from the catalog (service_plans); unknown codes show as-is.
  const { plans } = await loadServicePlans(supabase);
  const planName = (code: string) => planByCode(plans, code)?.name ?? code;
  const search = typeof query.q === "string" ? query.q.trim().replace(/[^\p{L}\p{N}\s.-]/gu, "").slice(0, 60) : "";
  const page = typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1;
  const start = (page - 1) * pageSize;
  const expiring = query.expiring === String(expiringPlanDays);
  const expiringOwners = expiring ? await expiringPlanOwners(supabase) : null;
  let request = createAdminClient().from("stores").select("id, name, slug, billing_owner_id", { count: "exact" }).order("created_at", { ascending: false }).order("id").range(start, start + pageSize - 1);
  if (search) request = request.or(`name.ilike.%${search}%,slug.ilike.%${search}%`);
  // No owner matches → an id that cannot exist, so the list is empty instead of unfiltered.
  if (expiring) request = request.in("billing_owner_id", expiringOwners?.size ? [...expiringOwners] : ["00000000-0000-0000-0000-000000000000"]);
  const stores = expiring && expiringOwners === null ? { data: null, error: new Error("expiring"), count: null } : await request;
  // One query for every owner on this page (not one per store); the first row per owner is the latest plan.
  const ownerIds = [...new Set((stores.data ?? []).flatMap((store) => store.billing_owner_id ? [store.billing_owner_id] : []))];
  const payments = ownerIds.length ? await supabase.from("merchant_plan_payments").select("user_id, plan, paid_at, valid_until").in("user_id", ownerIds).eq("status", "approved").order("valid_until", { ascending: false }).order("plan", { ascending: false }).order("id") : null;
  const latestByOwner = new Map<string, { plan: string; paid_at: string | null; valid_until: string | null }>();
  for (const payment of payments?.data ?? []) if (!latestByOwner.has(payment.user_id)) latestByOwner.set(payment.user_id, payment);
  let paymentsFailed = Boolean(payments?.error);
  // The API caps a response at 1000 rows: if it was cut, look up the owners it left out one by one.
  if (payments?.data && payments.data.length >= 1000) {
    const missing = ownerIds.filter((id) => !latestByOwner.has(id));
    const lookups = await Promise.all(missing.map((id) => supabase.from("merchant_plan_payments").select("user_id, plan, paid_at, valid_until").eq("user_id", id).eq("status", "approved").order("valid_until", { ascending: false }).order("plan", { ascending: false }).order("id").limit(1).maybeSingle()));
    for (const lookup of lookups) { if (lookup.error) paymentsFailed = true; else if (lookup.data) latestByOwner.set(lookup.data.user_id, lookup.data); }
  }
  const rows = (stores.data ?? []).map((store) => store.billing_owner_id
    ? { store, payment: latestByOwner.get(store.billing_owner_id) ?? null, error: paymentsFailed }
    : { store, payment: null, error: false });
  function pageHref(next: number) { const params = new URLSearchParams({ page: String(next) }); if (search) params.set("q", search); if (expiring) params.set("expiring", String(expiringPlanDays)); return `/admin/subscriptions?${params}`; }
  const total = stores.count ?? 0;
  return <main className="admin-content subscriptions-page subscriptions-list">
    <header className="subscriptions-list-heading">
      <div><div className="dashboard-kicker">QUẢN LÝ KINH DOANH / ĐĂNG KÝ DỊCH VỤ</div><h1 className="admin-page-title">Đăng ký dịch vụ</h1><p>Theo dõi gói và lịch sử thanh toán của từng cửa hàng.</p></div>
      <Link className="subscriptions-secondary-button" href="/admin/plan-payments"><SidebarIcon name="payment" />Xem giao dịch</Link>
    </header>
    <form className="subscriptions-filter" method="get" role="search">
      <label><span>Tìm cửa hàng</span><span className="subscriptions-search-field"><SidebarIcon name="search" /><input type="search" name="q" defaultValue={search} maxLength={60} placeholder="Tên hoặc đường dẫn cửa hàng" /></span></label>
      {expiring && <input type="hidden" name="expiring" value={expiringPlanDays} />}
      <button type="submit">Tìm kiếm</button>
      <Link className="subscriptions-expiring-toggle" href={expiring ? "/admin/subscriptions" : `/admin/subscriptions?expiring=${expiringPlanDays}`} aria-pressed={expiring}>{expiring ? "✓ " : ""}Hết hạn trong {expiringPlanDays} ngày</Link>
      {(search || expiring) && <Link href="/admin/subscriptions">Xóa lọc</Link>}
    </form>
    <section className="subscriptions-panel"><div className="subscriptions-panel-heading"><span className="subscriptions-panel-icon" aria-hidden="true"><SidebarIcon name="store" /></span><div><h2>Danh sách cửa hàng</h2><p>Chọn cửa hàng để xem lịch sử gói và giao dịch.</p></div>{!stores.error && <span className="subscriptions-count">{total.toLocaleString("vi-VN")} cửa hàng</span>}</div>
      {stores.error ? <p className="subscriptions-empty" role="alert">Không tải được danh sách. Kiểm tra quyền truy cập và migration gói dịch vụ.</p> : rows.length === 0 ? <p className="subscriptions-empty">{expiring ? `Không có cửa hàng nào hết hạn gói trong ${expiringPlanDays} ngày tới.` : search ? "Không tìm thấy cửa hàng phù hợp." : "Chưa có cửa hàng nào."}</p> : <div className="subscriptions-scroll"><table><thead><tr><th>Cửa hàng</th><th>Gói gần nhất</th><th>Trạng thái</th><th>Thanh toán gần nhất</th><th>Ngày hết hạn</th><th><span className="sr-only">Thao tác</span></th></tr></thead><tbody>{rows.map(({ store, payment, error }) => {
        const state = error ? "Không tải được" : !store.billing_owner_id ? "Chưa liên kết" : !payment ? "Chưa có gói" : isActive(payment.valid_until) ? "Còn hiệu lực" : "Hết hạn";
        const tone = state === "Còn hiệu lực" ? "ok" : state === "Hết hạn" ? "bad" : state === "Không tải được" ? "warn" : undefined;
        return <tr key={store.id}><td><Link className="subscriptions-store" href={`/admin/stores/${store.id}`}>{store.name}</Link><small>/{store.slug}</small></td><td className={payment && !error ? "subscriptions-plan-cell" : undefined}>{error ? "—" : payment ? planName(payment.plan) : "—"}</td><td><span className="subscription-pill" data-tone={tone}>{state}</span></td><td>{date(payment?.paid_at)}</td><td>{date(payment?.valid_until)}</td><td className="subscriptions-action-cell"><Link className="subscriptions-link" href={`/admin/subscriptions/${store.id}`}>Chi tiết →</Link></td></tr>;
      })}</tbody></table></div>}
      {!stores.error && (page > 1 || start + pageSize < total) && <nav className="subscriptions-pagination" aria-label="Phân trang đăng ký"><p>Hiển thị {(start + 1).toLocaleString("vi-VN")}–{Math.min(start + pageSize, total).toLocaleString("vi-VN")} trong {total.toLocaleString("vi-VN")} cửa hàng</p><div>{page > 1 ? <Link href={pageHref(page - 1)} rel="prev">← Trước</Link> : <span aria-disabled="true">← Trước</span>}<span className="is-current" aria-current="page">Trang {page}</span>{start + pageSize < total ? <Link href={pageHref(page + 1)} rel="next">Tiếp →</Link> : <span aria-disabled="true">Tiếp →</span>}</div></nav>}
    </section>
    <p className="subscriptions-note"><span aria-hidden="true"><SidebarIcon name="info" /></span><span><strong>Cách tính trạng thái:</strong> từ giao dịch đã xác nhận và hạn gói; ngày bắt đầu chưa được lưu riêng. Tài khoản chưa tạo cửa hàng xem tại <Link href="/admin/plan-payments">Thanh toán & giao dịch</Link>.</span></p>
  </main>;
}
