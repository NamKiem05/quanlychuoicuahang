import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { loadServicePlans, planByCode } from "@/lib/merchant-plans";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { expiringPlanDays, expiringPlanOwners } from "@/lib/admin/expiring-plans";
import Pager from "@/components/ui/pager";
import PlanStateBadge, { planState } from "./plan-state-badge";
import "../admin-list.css";

export const metadata = { title: "Đăng ký dịch vụ | Quản trị" };
const pageSize = 25;
const dateFormatter = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
function date(value: string | null | undefined) { return value ? dateFormatter.format(new Date(value)) : "—"; }

export default async function Subscriptions({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; expiring?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "billing.view");
  // Plan names and prices come from the catalog (service_plans); unknown codes show as-is.
  const plansRequest = loadServicePlans(supabase);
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
  const { plans } = await plansRequest;
  const planName = (code: string) => planByCode(plans, code)?.name ?? code;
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
  const listHref = (onlyExpiring: boolean) => { const params = new URLSearchParams({ ...(search && { q: search }), ...(onlyExpiring && { expiring: String(expiringPlanDays) }) }).toString(); return "/admin/subscriptions" + (params && `?${params}`); };
  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div><h1>Đăng ký dịch vụ</h1><p className="ui-page-meta">Gói và lịch sử thanh toán của từng cửa hàng.</p></div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/admin/plan-payments"><SidebarIcon name="payment" />Xem giao dịch</Link></div>
    </header>
    <section className="ui-card" aria-label="Danh sách cửa hàng">
      <nav className="ui-segmented" aria-label="Lọc theo hạn gói">
        <Link href={listHref(false)} aria-current={expiring ? undefined : "page"}>Tất cả{!expiring && !stores.error && <> <span className="ui-count">{total.toLocaleString("vi-VN")}</span></>}</Link>
        <Link href={listHref(true)} aria-current={expiring ? "page" : undefined}>Hết hạn trong {expiringPlanDays} ngày{expiring && !stores.error && <> <span className="ui-count">{total.toLocaleString("vi-VN")}</span></>}</Link>
      </nav>
      <form className="al-tools" method="get" role="search">
        {expiring && <input type="hidden" name="expiring" value={expiringPlanDays} />}
        <label className="ui-field al-search">Tìm cửa hàng<input className="ui-input" type="search" name="q" defaultValue={search} maxLength={60} placeholder="Tên hoặc đường dẫn cửa hàng" /></label>
        <button className="ui-btn" type="submit">Tìm</button>
        {(search || expiring) && <Link className="ui-link" href="/admin/subscriptions">Xóa bộ lọc</Link>}
      </form>
      {stores.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được danh sách. Kiểm tra quyền truy cập và migration gói dịch vụ.</p>
        : rows.length === 0 ? <div className="ui-empty"><b>{expiring ? `Không có cửa hàng nào hết hạn gói trong ${expiringPlanDays} ngày tới` : search ? "Không tìm thấy cửa hàng phù hợp" : "Chưa có cửa hàng nào"}</b></div>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Cửa hàng</th><th scope="col">Gói gần nhất</th><th scope="col">Trạng thái</th><th scope="col">Thanh toán gần nhất</th><th scope="col">Ngày hết hạn</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{rows.map(({ store, payment, error }) => <tr key={store.id}>
            <td><Link className="al-store" href={`/admin/stores/${store.id}`} title={store.name}><b>{store.name}</b></Link><small>/{store.slug}</small></td>
            <td>{error || !payment ? <span className="al-muted">—</span> : planName(payment.plan)}</td>
            <td><PlanStateBadge state={planState({ failed: error, linked: Boolean(store.billing_owner_id), plan: payment })} /></td>
            <td className="al-nowrap">{date(payment?.paid_at)}</td>
            <td className="al-nowrap">{date(payment?.valid_until)}</td>
            <td className="al-end"><Link className="ui-btn ui-btn-sm" href={`/admin/subscriptions/${store.id}`} aria-label={`Chi tiết gói của ${store.name}`}>Chi tiết</Link></td>
          </tr>)}</tbody>
        </table></div>}
      {!stores.error && <Pager page={page} pages={Math.max(page, Math.ceil(total / pageSize))} total={total} unit="cửa hàng" href={pageHref} />}
    </section>
    <p className="ui-note"><b>Cách tính trạng thái:</b> từ giao dịch đã xác nhận và hạn gói. Tài khoản chưa tạo cửa hàng xem tại <Link className="ui-link" href="/admin/plan-payments">Thanh toán gói</Link>.</p>
  </main>;
}
