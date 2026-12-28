import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { formatPlanAmount, loadServicePlans, planByCode } from "@/lib/merchant-plans";
import Toast from "@/components/ui/toast";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { toastVariantForMessage } from "@/lib/toast";
import { grantPlanTime } from "../actions";
import Pager from "@/components/ui/pager";
import StatCard from "@/components/ui/stat-card";
import FormDialog from "../../form-dialog";
import PlanStateBadge, { planState } from "../plan-state-badge";
import "../../admin-list.css";

const grantMessages: Record<string, string> = {
  "grant-done": "Đã tặng thời gian gói. Thời gian được cộng nối sau thời gian gói hiện có.",
  "grant-invalid": "Hãy chọn gói, số ngày từ 1 đến 365 và nhập lý do (3–500 ký tự).",
  "grant-no-owner-failed": "Cửa hàng chưa có chủ thanh toán nên không cần và không thể tặng thời gian gói.",
  "grant-failed": "Chưa tặng được thời gian gói. Hãy thử lại.",
};

const dateFormatter = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
function date(value: string | null | undefined) { return value ? dateFormatter.format(new Date(value)) : "—"; }
const dayMs = 86_400_000;
/** Whole days left until `until` (0 when it has passed). */
function daysLeft(until: string | null | undefined) { return until ? Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / dayMs)) : 0; }
/** Share of the current period already used, 0–100, for the progress bar. */
function periodUsed(from: string | null | undefined, until: string | null | undefined) {
  if (!from || !until) return null;
  const start = Date.parse(from), end = Date.parse(until);
  return end > start ? Math.min(100, Math.max(0, Math.round(((Date.now() - start) / (end - start)) * 100))) : null;
}
const dayFormatter = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
function day(value: string | null | undefined) { return value ? dayFormatter.format(new Date(value)) : "—"; }
/** Badge tone per payment status; the rest stays grey. */
const statusTones: Record<string, string> = { pending: " ui-badge-warning", approved: " ui-badge-success", needs_review: " ui-badge-danger" };
const statuses: Record<string, string> = { pending: "Chờ thanh toán", approved: "Đã xác nhận", expired: "Hết hạn", cancelled: "Đã hủy yêu cầu", needs_review: "Cần đối soát" };
const pageSize = 25;

export default async function SubscriptionDetail({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ page?: string; message?: string }> }) {
  await connection();
  const [{ storeId }, query, supabase] = await Promise.all([params, searchParams, createClient()]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(storeId)) notFound();
  await requirePlatformPermission(supabase, "billing.view");
  // Plan names and prices come from the catalog (service_plans); unknown codes show as-is.
  const [permissions, { plans }, storeResult] = await Promise.all([
    myPlatformPermissions(supabase),
    loadServicePlans(supabase),
    createAdminClient().from("stores").select("id, name, slug, billing_owner_id").eq("id", storeId).maybeSingle(),
  ]);
  const canManage = hasPermission(permissions, "billing.manage");
  const planName = (code: string) => planByCode(plans, code)?.name ?? code;
  if (storeResult.error) return <main className="admin-content ui-page"><p className="ui-alert ui-alert-danger" role="alert">Không tải được cửa hàng.</p><Link className="ui-link" href="/admin/subscriptions">Về danh sách đăng ký</Link></main>;
  const store = storeResult.data;
  if (!store) notFound();
  const page = typeof query.page === "string" && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1;
  const start = (page - 1) * pageSize;
  // Latest plan, one page of history and the paid total, all at once.
  const [current, history, paidRows] = store.billing_owner_id ? await Promise.all([
    supabase.from("merchant_plan_payments").select("plan, paid_at, valid_from, valid_until").eq("user_id", store.billing_owner_id).eq("status", "approved").order("valid_until", { ascending: false }).order("plan", { ascending: false }).order("id").limit(1).maybeSingle(),
    supabase.from("merchant_plan_payments").select("id, plan, amount_vnd, upgrade_amount_vnd, upgrade_expires_at, received_amount_vnd, status, created_at, paid_at, valid_from, valid_until, transfer_code, is_trial, is_admin_grant, grant_reason", { count: "exact" }).eq("user_id", store.billing_owner_id).order("created_at", { ascending: false }).order("id").range(start, start + pageSize - 1),
    // Money actually paid (approved, not trials or admin grants), for the summary.
    supabase.from("merchant_plan_payments").select("amount_vnd, upgrade_amount_vnd, received_amount_vnd").eq("user_id", store.billing_owner_id).eq("status", "approved").eq("is_trial", false).eq("is_admin_grant", false),
  ]) : [null, null, null];
  const totalPaid = paidRows?.data?.reduce((sum, row) => sum + (row.received_amount_vnd ?? row.upgrade_amount_vnd ?? row.amount_vnd), 0) ?? null;
  const plan = current?.data;
  // Grants: any plan on sale or retired (drafts were never sold).
  const grantablePlans = plans.filter((option) => option.status !== "draft");
  const message = query.message && Object.hasOwn(grantMessages, query.message) ? query.message : null;
  const state = planState({ failed: Boolean(current?.error), linked: Boolean(store.billing_owner_id), plan });
  const active = state === "active";
  const left = active ? daysLeft(plan?.valid_until) : 0;
  const used = active ? periodUsed(plan?.valid_from, plan?.valid_until) : null;
  const historyTotal = history?.count ?? 0;

  return <main className="admin-content ui-page">
    <Toast message={message ? grantMessages[message] : undefined} variant={message ? toastVariantForMessage(message) : "success"} />
    <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/admin/subscriptions"><SidebarIcon name="arrowLeft" />Đăng ký dịch vụ</Link>
    <header className="ui-page-head">
      <div><h1>{store.name}</h1><p className="ui-page-meta">/{store.slug} <PlanStateBadge state={state} /></p></div>
      <div className="ui-page-actions" id="tang-thoi-gian">
        <Link className="ui-btn" href={`/admin/stores/${store.id}`}>Hồ sơ cửa hàng</Link>
        {store.billing_owner_id && canManage && grantablePlans.length > 0 && <FormDialog trigger={<><SidebarIcon name="gift" />Tặng thời gian</>} triggerClassName="ui-btn ui-btn-primary" title="Tặng hoặc gia hạn thời gian gói"
          note="Dùng để bù ngày khi có sự cố, kéo dài dùng thử hoặc ghi nhận khách đã trả ngoài hệ thống. Không tính doanh thu; thời gian được cộng nối sau thời gian gói hiện có.">
          <form action={grantPlanTime} key={historyTotal}>
            <div className="ui-dialog-body al-dialog-form">
              <input type="hidden" name="store_id" value={store.id} />
              <div className="ui-form-grid">
                <label className="ui-field"><span className="ui-required">Gói</span><select className="ui-select" name="plan" required defaultValue={plan && grantablePlans.some((option) => option.code === plan.plan) ? plan.plan : grantablePlans[0].code}>{grantablePlans.map((option) => <option key={option.code} value={option.code}>{option.name}{option.status === "retired" ? " (ngừng bán)" : ""}</option>)}</select></label>
                <label className="ui-field"><span className="ui-required">Số ngày</span><span className="ui-group" data-align="end"><input name="days" type="number" required min={1} max={365} step={1} defaultValue={30} /><span>ngày</span></span></label>
                <label className="ui-field ui-span-full"><span className="ui-required">Lý do</span><input className="ui-input" name="reason" required minLength={3} maxLength={500} placeholder="Ví dụ: Bù 7 ngày do lỗi đặt hàng ngày 01/12" /></label>
              </div>
            </div>
            <div className="ui-dialog-actions"><button className="ui-btn ui-btn-primary" type="submit">Tặng thời gian</button></div>
          </form>
        </FormDialog>}
      </div>
    </header>

    <section className="ui-stats" aria-label="Thông tin gói">
      <StatCard label="Gói gần nhất" value={current?.error ? "—" : plan ? planName(plan.plan) : "Chưa có"} note={current?.error ? "Không tải được" : active ? `Còn ${left} ngày` : plan ? "Đã hết hạn" : undefined} />
      <StatCard label="Ngày hết hạn" value={day(plan?.valid_until)} note={used !== null ? <><span className="ui-bar" role="progressbar" aria-label="Thời gian đã dùng của kỳ hiện tại" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used}><i style={{ width: `${used}%` }} /></span>Đã dùng {used}% kỳ này</> : undefined} />
      <StatCard label="Thanh toán gần nhất" value={day(plan?.paid_at)} />
      <StatCard label="Tổng đã thanh toán" value={paidRows?.error || totalPaid === null ? "—" : formatPlanAmount(totalPaid)} note={paidRows?.error ? "Không tải được" : paidRows?.data ? `${paidRows.data.length} giao dịch đã xác nhận` : undefined} />
    </section>

    <section className="ui-card"><div className="ui-card-head"><div><h2>Lịch sử giao dịch gói</h2><p>Gồm mua mới, gia hạn, nâng cấp, dùng thử và thời gian được tặng.</p></div><Link href="/admin/plan-payments">Xem mọi giao dịch</Link></div>
      {!store.billing_owner_id ? <p className="ui-note">Cửa hàng chưa liên kết chủ thanh toán.</p>
        : history?.error ? <p className="ui-alert ui-alert-danger" role="alert">Không tải được lịch sử giao dịch.</p>
        : !history?.data?.length ? <p className="ui-note">Chưa có giao dịch gói.</p>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Gói</th><th scope="col">Loại</th><th scope="col" className="ui-num">Số tiền</th><th scope="col">Trạng thái</th><th scope="col">Ngày tạo</th><th scope="col">Ngày thanh toán</th><th scope="col">Hiệu lực</th><th scope="col">Mã giao dịch</th></tr></thead>
          <tbody>{history.data.map((item) => {
            const late = item.paid_at && item.upgrade_expires_at && Date.parse(item.paid_at) >= Date.parse(item.upgrade_expires_at);
            return <tr key={item.id}>
              <td><b>{planName(item.plan)}</b></td>
              <td>{item.is_admin_grant ? "Admin tặng" : item.is_trial ? "Dùng thử" : item.upgrade_amount_vnd != null ? "Nâng cấp" : "Mua mới, gia hạn"}{item.is_admin_grant && item.grant_reason && <small className="al-reason" title={item.grant_reason}>{item.grant_reason}</small>}</td>
              <td className="ui-num"><b>{formatPlanAmount(item.received_amount_vnd ?? item.upgrade_amount_vnd ?? item.amount_vnd)}</b></td>
              <td><span className={`ui-badge${late ? " ui-badge-danger" : statusTones[item.status] ?? ""}`}>{late ? "Cần đối soát" : statuses[item.status] ?? item.status}</span></td>
              <td className="al-nowrap">{date(item.created_at)}</td>
              <td className="al-nowrap">{date(item.paid_at)}</td>
              <td className="al-nowrap">{item.valid_from ? <>{day(item.valid_from)}<small>đến {day(item.valid_until)}</small></> : day(item.valid_until)}</td>
              <td><span className="al-code">{item.transfer_code}</span></td>
            </tr>;
          })}</tbody>
        </table></div>}
      {history && !history.error && <Pager page={page} pages={Math.max(page, Math.ceil(historyTotal / pageSize))} total={historyTotal} unit="giao dịch" href={(next) => `/admin/subscriptions/${store.id}?page=${next}`} />}
    </section>
    <p className="ui-note"><b>Chưa hỗ trợ:</b> hủy, tạm dừng hoặc rút ngắn gói đang chạy. Tiền khách trả nhưng chưa kích hoạt được gói được xử lý tại <Link className="ui-link" href="/admin/plan-payments#doi-soat">Thanh toán gói, mục Cần đối soát</Link>.{store.billing_owner_id && !canManage && " Chỉ nhân viên tài chính hoặc quản trị viên được tặng thời gian gói."}</p>
  </main>;
}
