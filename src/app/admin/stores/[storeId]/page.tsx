import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { loadServicePlans, planByCode } from "@/lib/merchant-plans";
import Toast from "@/components/ui/toast";
import { setStoreModule, resetStoreModule } from "../module-actions";
import { featureEnabled } from "@/lib/mvp-features";
import PasswordHelp from "./password-help";
import StoreStaff from "./store-staff";
import StoreCare from "./store-care";
import { careMessages } from "../../store-health/care-note";
import StatCard from "@/components/ui/stat-card";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StoreBadge from "../store-badge";
import FormDialog from "../../form-dialog";
import { setStoreAppHidden } from "../../actions";
import { AppVisibilityBadge, HideFromAppForm, hideFromAppNote } from "../app-visibility";
import { appVisibility } from "@/lib/store-app-visibility";
import { toastVariantForMessage } from "@/lib/toast";
import "../../admin-list.css";

export const metadata = { title: "Chi tiết cửa hàng | Quản trị" };
const domainStatuses: Record<string, string> = { verified: "Đã xác minh", pending: "Chờ xác minh", failed: "Cần cấu hình lại" };
const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "long", timeZone: "Asia/Ho_Chi_Minh" });
const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const messages: Record<string, string> = {
  updated: "Đã cập nhật thông tin cửa hàng.",
  "module-updated": "Đã cập nhật module cửa hàng.",
  "module-failed": "Chưa cập nhật được module.",
  "app-hidden": "Đã ẩn cửa hàng khỏi app.",
  "app-released": "Đã bỏ ẩn. Cửa hàng trở về lựa chọn của chủ quán.",
  "app-reason-invalid": "Lý do cần từ 5 đến 300 ký tự.",
  "app-visibility-failed": "Chưa đổi được hiển thị trên app. Hãy thử lại.",
};
function date(value: string | null | undefined) { return value ? dateFormat.format(new Date(value)) : "Chưa có dữ liệu"; }
function count(value: number | null) { return value === null ? "—" : value.toLocaleString("vi-VN"); }
function isPlanActive(validUntil: string | null | undefined) { return Boolean(validUntil && Date.parse(validUntil) > Date.now()); }

export default async function AdminStoreDetail({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ message?: string }> }) {
  const [{ storeId }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId)) notFound();
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "stores.view");
  const granted = await myPlatformPermissions(supabase);
  const canManage = hasPermission(granted, "stores.manage");
  // Plan names and prices come from the catalog (service_plans); unknown codes show as-is.
  const { plans } = await loadServicePlans(supabase);
  const planLabel = (code: string) => planByCode(plans, code)?.name ?? code;
  const storeResult = await createAdminClient().from("stores").select("id, name, slug, description, phone, address, logo_url, status, created_at, created_by, billing_owner_id, show_in_app").eq("id", storeId).maybeSingle();
  if (storeResult.error) return <main className="admin-content ui-page"><p className="ui-alert ui-alert-danger" role="alert">Không tải được thông tin cửa hàng. Vui lòng thử lại.</p><Link className="ui-link" href="/admin/stores">Về danh sách cửa hàng</Link></main>;
  const store = storeResult.data;
  if (!store) notFound();

  const [modules, moduleSettings] = await Promise.all([supabase.from("platform_modules").select("code,name,description,default_enabled").order("name"), supabase.from("store_module_settings").select("module_code,enabled").eq("store_id", store.id)]);
  const moduleStates = await Promise.all((modules.data ?? []).map(async (module) => ({ code: module.code, result: await supabase.rpc("store_module_enabled", { target_store: store.id, target_module: module.code }) })));
  const [domains, members, products, orders, revenue, rating, appBlock] = await Promise.all([
    supabase.from("store_domains").select("id, hostname, verification_status").eq("store_id", store.id).order("created_at"),
    supabase.from("store_members").select("user_id, role, created_at").eq("store_id", store.id).eq("role", "owner").order("created_at"),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", store.id),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("store_id", store.id),
    supabase.rpc("get_admin_store_sales_revenue", { requested_store_id: store.id }),
    supabase.rpc("store_review_summaries", { p_store_ids: [store.id] }),
    supabase.from("store_app_blocks").select("reason, owner_show_in_app, hidden_at").eq("store_id", store.id).maybeSingle(),
  ]);
  const ratingRow = ((rating.data ?? []) as { review_count: number; average_rating: number | string | null }[])[0];
  const ratingCount = Number(ratingRow?.review_count ?? 0);
  const ratingLabel = ratingCount ? Number(ratingRow?.average_rating ?? 0).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : null;
  const ownerId = (members.data ?? []).find((member) => member.role === "owner" && member.user_id === store.billing_owner_id)?.user_id
    ?? (members.data ?? []).find((member) => member.role === "owner")?.user_id ?? store.created_by;
  const [profile, plan] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", ownerId).maybeSingle(),
    store.billing_owner_id ? supabase.from("merchant_plan_payments").select("plan, paid_at, valid_until").eq("user_id", store.billing_owner_id).eq("status", "approved").order("valid_until", { ascending: false }).order("plan", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  let email: string | null = null;
  let emailUnavailable = false;
  try {
    const result = await createAdminClient().auth.admin.getUserById(ownerId);
    emailUnavailable = Boolean(result.error);
    email = result.data?.user?.email ?? null;
  } catch { emailUnavailable = true; }
  const planRow = plan.data;
  const planActive = isPlanActive(planRow?.valid_until);
  const planName = !store.billing_owner_id ? "Cửa hàng chưa liên kết gói" : planRow ? planLabel(planRow.plan) : "Chưa có gói đã thanh toán";
  const fields = [
    { label: "Đường dẫn cửa hàng", value: `/${store.slug}` },
    { label: "Ngày đăng ký", value: date(store.created_at) },
    { label: "Số điện thoại", value: store.phone || "Chưa cập nhật" },
    { label: "Địa chỉ", value: store.address || "Chưa cập nhật" },
    { label: "Chủ sở hữu", value: profile.error || members.error ? "Không tải được thông tin" : profile.data?.display_name || "Chưa cập nhật tên" },
    { label: "Email liên hệ", value: emailUnavailable ? "Không tải được email tài khoản chủ sở hữu" : email || "Chưa cập nhật email" },
    { label: "Mã cửa hàng", value: store.id },
  ];
  const block = appBlock.data;
  const appTarget = <><input type="hidden" name="store_id" value={store.id} /><input type="hidden" name="return_to" value="detail" /></>;
  const modulesFailed = Boolean(modules.error || moduleSettings.error || moduleStates.some((state) => state.result.error));

  return <main className="admin-content ui-page">
    <Toast message={query.message ? careMessages[query.message]?.text ?? messages[query.message] : undefined} variant={query.message ? careMessages[query.message]?.variant ?? toastVariantForMessage(query.message) : "success"} />
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/admin/stores"><SidebarIcon name="arrowLeft" />Cửa hàng</Link>
    <header className="ui-page-head">
      <div className="al-record">
        <span className="al-logo" aria-hidden="true">{store.logo_url ? <Image src={store.logo_url} width={56} height={56} alt="" unoptimized /> : store.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>
        <div><h1>{store.name}</h1><p className="ui-page-meta">/{store.slug} <StoreBadge status={store.status} /></p></div>
      </div>
      <div className="ui-page-actions">
        <Link className="ui-btn" href={`/${store.slug}`} target="_blank" rel="noopener noreferrer">Xem trang cửa hàng</Link>
        {canManage && <Link className="ui-btn ui-btn-primary" href={`/admin/stores/${store.id}/edit`}><SidebarIcon name="pencil" />Chỉnh sửa</Link>}
      </div>
    </header>

    <section className="ui-stats" aria-label="Số liệu cửa hàng">
      <StatCard label="Doanh thu bán hàng" value={revenue.error || revenue.data === null ? "—" : money.format(Number(revenue.data))} note={revenue.error ? "Chưa tải được doanh thu" : "Đơn đã thanh toán, không tính đơn hủy, từ chối"} />
      <StatCard label="Đơn hàng" value={count(orders.count)} note={orders.error ? "Không tải được dữ liệu" : "Từ trước tới nay"} />
      <StatCard label="Sản phẩm" value={count(products.count)} note={products.error ? "Không tải được dữ liệu" : "Tổng sản phẩm"} />
      <StatCard label="Đánh giá của khách" value={ratingLabel && !rating.error ? `${ratingLabel}/5` : "—"} note={rating.error ? "Không tải được dữ liệu" : ratingCount ? `Trung bình từ ${ratingCount.toLocaleString("vi-VN")} đánh giá` : "Chưa có đánh giá"} />
    </section>
    {revenue.error && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được doanh thu. Kiểm tra migration 202611180003_admin_store_revenue.sql và quyền truy cập.</p>}

    <div className="al-columns">
      <div>
        <section className="ui-card"><div className="ui-card-head"><div><h2>Thông tin cửa hàng</h2><p>Thông tin đăng ký và liên hệ</p></div></div>
          <dl className="al-fields">{fields.map((field) => <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}
            {store.description && <div><dt>Giới thiệu</dt><dd>{store.description}</dd></div>}</dl>
        </section>
        <section className="ui-card"><div className="ui-card-head"><div><h2>Module cửa hàng</h2><p>Bật hoặc tắt chức năng cho cửa hàng này.</p></div></div>
          {modulesFailed ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được module. Cần chạy migration 202611180036_store_modules.sql.</p> : modules.data?.length ? <ul className="al-rows">{modules.data.map((module) => {
            const explicit = moduleSettings.data?.find((row) => row.module_code === module.code);
            const enabled = moduleStates.find((state) => state.code === module.code)?.result.data === true;
            const target = <><input type="hidden" name="store_id" value={store.id} /><input type="hidden" name="module" value={module.code} /></>;
            return <li key={module.code}>
              <div><b>{module.name}</b><small>{module.description}</small><small>{explicit ? "Đặt riêng cho cửa hàng này" : "Theo ngành hàng"}</small></div>
              <div>
                <span className={`ui-badge${enabled ? " ui-badge-success" : ""}`}>{enabled ? "Đang bật" : "Đã tắt"}</span>
                {canManage && explicit && <form action={resetStoreModule}>{target}<button className="ui-btn ui-btn-ghost ui-btn-sm" type="submit">Theo ngành hàng</button></form>}
                {canManage && <form action={setStoreModule}>{target}<input type="hidden" name="enabled" value={String(!enabled)} /><button className="ui-btn ui-btn-sm" type="submit">{enabled ? "Tắt module" : "Bật module"}</button></form>}
              </div>
            </li>;
          })}</ul> : <p className="ui-note">Chưa có module nào.</p>}
        </section>
      </div>
      <div>
        <section className="ui-card"><div className="ui-card-head"><div><h2>Gói dịch vụ</h2><p>Thông tin gói của chủ thanh toán</p></div>
          {planRow && !plan.error && <div><span className={`ui-badge ${planActive ? "ui-badge-success" : "ui-badge-danger"}`}>{planActive ? "Còn hiệu lực" : "Đã hết hạn"}</span></div>}</div>
          {plan.error ? <p className="ui-note">Không tải được thông tin gói.</p> : <dl className="al-fields">
            <div><dt>Gói</dt><dd><b>{planName}</b></dd></div>
            <div><dt>Thanh toán gần nhất</dt><dd>{date(planRow?.paid_at)}</dd></div>
            <div><dt>Ngày hết hạn</dt><dd>{date(planRow?.valid_until)}</dd></div>
          </dl>}
        </section>
        <section className="ui-card"><div className="ui-card-head"><div><h2>Hiển thị trên app</h2><p>Khách có tìm thấy quán trong app hay không</p></div>
          {!appBlock.error && <div><AppVisibilityBadge value={appVisibility({ status: store.status, showInApp: store.show_in_app, blocked: Boolean(block) })} /></div>}</div>
          {appBlock.error ? <p className="ui-note">Không tải được trạng thái trên app.</p> : <>
            <dl className="al-fields">
              <div><dt>Chủ quán chọn</dt><dd>{(block ? block.owner_show_in_app : store.show_in_app) ? "Hiện trên app" : "Không hiện trên app"}</dd></div>
              {block && <><div><dt>GrowDesk ẩn từ</dt><dd>{date(block.hidden_at)}</dd></div><div><dt>Lý do</dt><dd>{block.reason}</dd></div></>}
            </dl>
            {canManage && <div className="al-form-actions">
              <FormDialog trigger={block ? "Sửa lý do" : "Ẩn khỏi app"} triggerClassName="ui-btn ui-btn-sm" title={block ? "Sửa lý do ẩn" : `Ẩn ${store.name} khỏi app`} note={hideFromAppNote}>
                <HideFromAppForm reason={block?.reason}>{appTarget}</HideFromAppForm>
              </FormDialog>
              {block && <form action={setStoreAppHidden}>{appTarget}<button className="ui-btn ui-btn-sm" type="submit" name="hidden" value="false">Bỏ ẩn</button></form>}
            </div>}
          </>}
        </section>
        <StoreCare store={store} canNote={canManage || hasPermission(granted, "support.manage")} />
        <PasswordHelp email={emailUnavailable ? null : email} />
        {featureEnabled("customDomains") && <section className="ui-card"><div className="ui-card-head"><div><h2>Tên miền</h2><p>Tên miền đã đăng ký cho cửa hàng</p></div><Link href="/admin/domains">Quản lý tên miền</Link></div>
          {domains.error ? <p className="ui-note">Không tải được tên miền.</p> : domains.data?.length ? <ul className="al-rows">{domains.data.map((domain) => <li key={domain.id}><div>{domain.hostname}</div><div><span className="ui-badge">{domainStatuses[domain.verification_status] ?? domain.verification_status}</span></div></li>)}</ul> : <p className="ui-note">Chưa có tên miền được đăng ký.</p>}
        </section>}
      </div>
    </div>
    <StoreStaff storeId={store.id} />
  </main>;
}
