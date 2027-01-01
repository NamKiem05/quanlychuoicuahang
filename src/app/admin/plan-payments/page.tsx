import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { formatPlanAmount, loadServicePlans, planByCode } from "@/lib/merchant-plans";
import Pager from "@/components/ui/pager";
import { featureEnabled } from "@/lib/mvp-features";
import Toast from "@/components/ui/toast";
import { toastVariantForMessage } from "@/lib/toast";
import ReviewQueue, { type ReviewDecision, type ReviewItem } from "./review-queue";
import "../admin-list.css";
import "./plan-payments.css";

const reviewMessages: Record<string, string> = {
  "review-activated": "Đã kích hoạt gói cho khoản thanh toán.",
  "review-refunded": "Đã ghi nhận hoàn tiền.",
  "review-dismissed": "Đã đóng mục đối soát.",
  "review-invalid": "Hãy nhập ghi chú (ít nhất 3 ký tự) và số tiền hợp lệ.",
  "review-amount-differs-failed": "Số tiền nhận khác giá gói nên không kích hoạt được. Hãy hoàn tiền.",
  "review-upgrade-expired-failed": "Báo giá nâng cấp đã hết hạn nên không kích hoạt được. Hãy hoàn tiền hoặc tặng thời gian.",
  "review-already-done-failed": "Mục này đã được xử lý trước đó. Trang đã được tải lại.",
  "review-refund-too-large-failed": "Số tiền hoàn lớn hơn số tiền đã nhận.",
  "review-failed": "Chưa xử lý được. Hãy thử lại.",
};

export const metadata = { title: "Thanh toán gói | Quản trị" };
export const instant = false;

const pageSize = 25;
const fields = "id, user_id, plan, amount_vnd, transfer_code, status, created_at, paid_at, sepay_transaction_id, valid_until";
const statuses = { pending: "Chờ thanh toán", approved: "Đã nhận tiền", expired: "Hết hạn", cancelled: "Đã hủy", needs_review: "Cần đối soát" };
const statusTones: Partial<Record<keyof typeof statuses, string>> = { pending: " ui-badge-warning", approved: " ui-badge-success", needs_review: " ui-badge-danger" };
const dates = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function formatDate(value: string | null) {
  return value ? dates.format(new Date(value)) : "—";
}

export default async function AdminPlanPayments({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string; message?: string }> }) {
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "billing.view");
  const canManage = hasPermission(await myPlatformPermissions(supabase), "billing.manage");
  // Plan names and prices come from the catalog (service_plans); unknown codes show as-is.
  const plansRequest = loadServicePlans(supabase);
  // Reconciliation: open items and the latest decisions (admin RLS on plan_payment_reviews).
  const reconciliationRequest = Promise.all([
    supabase.rpc("admin_plan_review_queue"),
    supabase.from("plan_payment_reviews").select("id, payment_id, sepay_transaction_id, vnpay_transaction_no, action, refunded_amount_vnd, note, resolved_by, resolved_at")
      .order("resolved_at", { ascending: false }).limit(15),
  ]);
  const { plans } = await plansRequest;
  const planName = (code: string) => planByCode(plans, code)?.name ?? code;

  const search = typeof query.q === "string" ? query.q.trim().replace(/[^a-z0-9-]/gi, "").slice(0, 120) : "";
  const status = typeof query.status === "string" && Object.hasOwn(statuses, query.status) ? query.status : "";
  const page = typeof query.page === "string" && /^\d{1,6}$/.test(query.page) ? Math.max(1, Number(query.page)) : 1;
  const first = (page - 1) * pageSize;

  function loadPayments(columns: string) {
    let request = supabase.from("merchant_plan_payments").select(columns, { count: "exact" });
    if (search) request = request.or(`transfer_code.ilike.${search},sepay_transaction_id.eq.${search},vnpay_transaction_no.eq.${search}`);
    if (status) request = request.eq("status", status);
    return request.order("created_at", { ascending: false }).order("id").range(first, first + pageSize - 1);
  }

  const upgradeFields = `${fields}, upgrade_amount_vnd, upgrade_expires_at`;
  // Newest columns first (admin grants: 202612020007), then the older column sets.
  const grantFields = await loadPayments(`${upgradeFields}, received_amount_vnd, bank_reference, vnpay_transaction_no, is_admin_grant, grant_reason`);
  const bankFields = grantFields.error?.code === "42703" ? await loadPayments(`${upgradeFields}, received_amount_vnd, bank_reference, vnpay_transaction_no`) : grantFields;
  const extended = bankFields.error?.code === "42703" ? await loadPayments(`${upgradeFields}, received_amount_vnd`) : bankFields;
  const withUpgrades = extended.error?.code === "42703" ? await loadPayments(upgradeFields) : extended;
  const result = withUpgrades.error?.code === "42703" ? await loadPayments(fields) : withUpgrades;
  type Payment = {
    id: string; user_id: string; plan: string; amount_vnd: number; transfer_code: string;
    status: keyof typeof statuses; created_at: string; paid_at: string | null;
    sepay_transaction_id: string | null; valid_until: string | null;
    upgrade_amount_vnd?: number | null; upgrade_expires_at?: string | null;
    received_amount_vnd?: number | null;
    bank_reference?: string | null;
    vnpay_transaction_no?: string | null;
    is_admin_grant?: boolean;
    grant_reason?: string | null;
  };
  const rows = (result.data ?? []) as unknown as Payment[];
  const owners = [...new Set(rows.map((row) => row.user_id))];
  const { data: profiles } = owners.length
    ? await supabase.from("profiles").select("id, display_name").in("id", owners)
    : { data: [] };
  const names = new Map(profiles?.map((profile) => [profile.id, profile.display_name]));

  const [queueResult, decisionsResult] = await reconciliationRequest;
  const reviewItems = (queueResult.data ?? []) as ReviewItem[];
  const decisionRows = (decisionsResult.data ?? []) as { id: string; payment_id: string | null; sepay_transaction_id: string | null; vnpay_transaction_no: string | null; action: ReviewDecision["action"]; refunded_amount_vnd: number | null; note: string; resolved_by: string; resolved_at: string }[];
  const decisionPaymentIds = decisionRows.flatMap((row) => row.payment_id ? [row.payment_id] : []);
  const resolverIds = [...new Set(decisionRows.map((row) => row.resolved_by))];
  const [decisionPayments, resolvers] = await Promise.all([
    decisionPaymentIds.length ? supabase.from("merchant_plan_payments").select("id, transfer_code").in("id", decisionPaymentIds) : { data: [] as { id: string; transfer_code: string }[] },
    resolverIds.length ? supabase.from("profiles").select("id, display_name").in("id", resolverIds) : { data: [] as { id: string; display_name: string | null }[] },
  ]);
  const codeById = new Map((decisionPayments.data ?? []).map((row) => [row.id, row.transfer_code]));
  const resolverName = new Map((resolvers.data ?? []).map((row) => [row.id, row.display_name]));
  const decisions: ReviewDecision[] = decisionRows.map((row) => ({
    id: row.id, action: row.action, refunded_amount_vnd: row.refunded_amount_vnd, note: row.note, resolved_at: row.resolved_at,
    resolver: resolverName.get(row.resolved_by) || "Quản trị viên",
    target: row.payment_id ? codeById.get(row.payment_id) ?? row.payment_id : row.sepay_transaction_id ? `SePay ${row.sepay_transaction_id}` : `VNPay ${row.vnpay_transaction_no}`,
  }));
  const message = query.message && Object.hasOwn(reviewMessages, query.message) ? query.message : null;

  function pageHref(nextPage: number) {
    return `/admin/plan-payments?${new URLSearchParams({ q: search, status, page: String(nextPage) })}`;
  }

  const total = result.count ?? 0;

  return (
    <main className="admin-content ui-page">
      <header className="ui-page-head"><div>
        <h1>Thanh toán gói</h1>
        <p className="ui-page-meta">Đối soát phí dịch vụ theo mã chuyển khoản, mã giao dịch SePay hoặc VNPay.</p>
      </div></header>
      <Toast message={message ? reviewMessages[message] : undefined} variant={message ? toastVariantForMessage(message) : "success"} />
      <ReviewQueue items={reviewItems} decisions={decisions} planName={planName} error={Boolean(queueResult.error)} canManage={canManage} />
      <section className="ui-card" aria-labelledby="plan-payments-results">
        <div className="ui-card-head"><div><h2 id="plan-payments-results">Giao dịch</h2></div>{!result.error && <span>{total.toLocaleString("vi-VN")} giao dịch</span>}</div>
        <form className="al-tools al-tools-first" action="/admin/plan-payments" role="search">
          <label className="ui-field al-search">Mã giao dịch<input className="ui-input" name="q" type="search" defaultValue={search} maxLength={120} placeholder="Mã GGP, mã SePay hoặc VNPay" /></label>
          <label className="ui-field">Trạng thái<select className="ui-select" name="status" defaultValue={status}>
            <option value="">Tất cả trạng thái</option>
            {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <button className="ui-btn" type="submit">Lọc</button>
          {(search || status) && <Link className="ui-link" href="/admin/plan-payments">Xóa bộ lọc</Link>}
        </form>
        {result.error ? <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được giao dịch thanh toán gói.</p>
          : rows.length === 0 ? <div className="ui-empty"><b>{search || status ? "Không có giao dịch khớp bộ lọc" : "Chưa có giao dịch thanh toán gói"}</b><p>{search || status ? "Thử mã khác hoặc xóa bộ lọc." : "Khi chủ quán mua gói, giao dịch sẽ hiện ở đây."}</p></div>
          : <div className="ui-table-wrap al-wrap"><table className="ui-table">
            <thead><tr><th scope="col">Chủ cửa hàng</th><th scope="col">Gói dịch vụ</th><th scope="col" className="ui-num">Số tiền</th><th scope="col">Mã giao dịch</th><th scope="col">Trạng thái</th><th scope="col">Ngày nhận tiền</th><th scope="col">Hạn gói</th></tr></thead>
            <tbody>{rows.map((row) => {
              const late = row.paid_at && row.upgrade_expires_at && Date.parse(row.paid_at) >= Date.parse(row.upgrade_expires_at);
              const expected = row.upgrade_amount_vnd ?? row.amount_vnd;
              return <tr key={row.id}>
                <td><Link href={`/admin/accounts/${row.user_id}`}><b>{names.get(row.user_id) || "Chưa đặt tên"}</b></Link></td>
                <td>{planName(row.plan)}{row.upgrade_amount_vnd != null && <small>Nâng cấp</small>}{row.is_admin_grant ? <small className="al-reason" title={row.grant_reason ?? undefined}>Admin tặng: {row.grant_reason}</small> : Number(row.amount_vnd) === 0 && <small>Dùng thử miễn phí</small>}</td>
                <td className="ui-num"><b>{formatPlanAmount(row.received_amount_vnd ?? expected)}</b>{row.received_amount_vnd != null && row.received_amount_vnd !== expected && <small>Yêu cầu {formatPlanAmount(expected)}</small>}</td>
                <td><span className="al-code">{row.transfer_code}</span>{row.sepay_transaction_id && <small>SePay {row.sepay_transaction_id}</small>}{row.vnpay_transaction_no && <small>VNPay {row.vnpay_transaction_no}</small>}{row.bank_reference && <small>Đối soát ngân hàng {row.bank_reference}</small>}{featureEnabled("serviceInvoices") && ["pending", "approved"].includes(row.status) && !late && Number(row.amount_vnd) > 0 && <small><Link className="ui-link" href={`/admin/invoices/new?payment=${row.id}`}>Tạo chứng từ</Link></small>}</td>
                <td><span className={`ui-badge${late ? " ui-badge-danger" : statusTones[row.status] ?? ""}`}>{late ? "Cần đối soát" : statuses[row.status]}</span>{late && <small>Nhận tiền sau hạn</small>}{row.status === "needs_review" && <small>Nhận tiền sau khi hủy mã</small>}</td>
                <td className="al-nowrap">{formatDate(row.paid_at)}</td>
                <td className="al-nowrap">{formatDate(row.valid_until ?? row.upgrade_expires_at ?? null)}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        {!result.error && <Pager page={page} pages={Math.max(page, Math.ceil(total / pageSize))} total={total} unit="giao dịch" href={pageHref} />}
      </section>
    </main>
  );
}
