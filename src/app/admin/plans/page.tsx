import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { formatPlanAmount, loadServicePlans, planFeatureLabel, planFeatures, planPeriodLabel, planStatusLabels, type ServicePlan } from "@/lib/merchant-plans";
import { changeServicePlanStatus, saveServicePlan } from "./actions";
import PlanDialog from "./plan-dialog";
import "./plans.css";
import Toast from "@/components/ui/toast";

const notices: Record<string, { text: string; ok?: boolean }> = {
  created: { text: "Đã tạo gói ở trạng thái Bản nháp. Bấm “Mở bán” khi sẵn sàng.", ok: true },
  saved: { text: "Đã lưu thay đổi. Giá mới áp dụng cho lần mua hoặc gia hạn tiếp theo.", ok: true },
  "status-changed": { text: "Đã cập nhật trạng thái gói.", ok: true },
  deleted: { text: "Đã xóa bản nháp.", ok: true },
  invalid: { text: "Thông tin chưa hợp lệ. Hãy kiểm tra lại các ô nhập." },
  "invalid-code": { text: "Mã gói chỉ gồm chữ thường không dấu, số và dấu gạch ngang (2–40 ký tự)." },
  "code-taken": { text: "Mã gói này đã được dùng. Hãy chọn mã khác." },
  "price-too-low": { text: "Gói đang bán cần giá từ 1.000₫ để khách chuyển khoản được." },
  "in-use": { text: "Gói đã có người mua nên không thể xóa hay chuyển về bản nháp. Hãy dùng “Ngừng bán”." },
  failed: { text: "Chưa lưu được thay đổi." },
  "not-draft": { text: "Gói này không còn là bản nháp nên không xóa được. Gói đang bán hãy dùng “Ngừng bán”." },
  "not-found": { text: "Không tìm thấy gói này nữa (có thể đã bị xóa ở tab khác). Trang đã được tải lại." },
};

const limitFields = [["product_limit", "Số món tối đa"], ["staff_limit", "Số nhân viên tối đa"], ["monthly_order_limit", "Số đơn mỗi tháng"]] as const;

function PlanForm({ plan }: { plan?: ServicePlan }) {
  return <form className="plan-form" action={saveServicePlan}>
    {plan && <input type="hidden" name="original_code" value={plan.code} />}
    <div className="plan-form-grid">
      <label>Tên gói<input name="name" required minLength={2} maxLength={100} defaultValue={plan?.name} placeholder="Ví dụ: Gói Chuyên nghiệp" /></label>
      {plan
        ? <label>Mã gói<input value={plan.code} readOnly aria-readonly="true" /></label>
        : <label>Mã gói <small>Không đổi được sau khi tạo</small><input name="code" required pattern="[a-z0-9][a-z0-9\-]{1,39}" maxLength={40} placeholder="vd: chuyen-nghiep" /></label>}
      <label>Giá (₫)<input type="number" name="price_vnd" min="0" max="100000000" step="1000" required defaultValue={plan?.price_vnd ?? 99000} /></label>
      <label>Chu kỳ (tháng)<input type="number" name="billing_months" min="1" max="36" required defaultValue={plan?.billing_months ?? 1} /></label>
      <label>Thứ tự hiển thị <small>Nhỏ đứng trước</small><input type="number" name="sort_order" min="-1000" max="1000" required defaultValue={plan?.sort_order ?? 100} /></label>
      <label>Dùng thử (ngày) <small>Mỗi tài khoản một lần, không cần chuyển khoản</small><input type="number" name="trial_days" min="0" max="365" required defaultValue={plan?.trial_days ?? 0} /></label>
    </div>
    <label>Mô tả ngắn<textarea name="description" maxLength={1000} rows={2} defaultValue={plan?.description} placeholder="Hiện dưới tên gói ở trang chọn gói" /></label>
    <fieldset className="plan-fieldset">
      <legend>Tính năng mở khóa</legend>
      <p>Database kiểm tra đúng các tính năng này theo gói hiện tại của quán.</p>
      <div className="plan-feature-checks">
        {planFeatures.map((feature) => <label key={feature.id}><input type="checkbox" name="features" value={feature.id} defaultChecked={plan?.features.includes(feature.id)} /> {feature.label}</label>)}
      </div>
    </fieldset>
    <label>Điểm nổi bật hiển thị cho khách <small>Mỗi dòng một ý, tối đa 12 dòng</small>
      <textarea name="highlights" rows={4} defaultValue={plan?.highlights.join("\n")} placeholder={"Website riêng\nQuản lý thực đơn\nTạo mã khuyến mãi"} />
    </label>
    <fieldset className="plan-fieldset">
      <legend>Giới hạn</legend>
      <p>Để trống nếu không giới hạn. Khi đạt giới hạn, quán không thêm được món hay mời thêm nhân viên, và khách không đặt được đơn mới tới hết tháng (đơn bị từ chối hoặc hủy không tính). Đơn và món đã có không bị ảnh hưởng.</p>
      <div className="plan-form-grid plan-form-grid-3">{limitFields.map(([key, label]) => <label key={key}>{label}<input type="number" name={key} min="0" max="10000000" defaultValue={plan?.[key] ?? ""} placeholder="Không giới hạn" /></label>)}</div>
    </fieldset>
    <div className="plan-form-actions"><button className="plan-primary-button" type="submit">{plan ? "Lưu thay đổi" : "Tạo gói (bản nháp)"}</button></div>
  </form>;
}

function StatusButton({ code, operation, label, danger }: { code: string; operation: string; label: string; danger?: boolean }) {
  return <form action={changeServicePlanStatus}>
    <input type="hidden" name="code" value={code} />
    <button className={danger ? "plan-delete" : undefined} name="operation" value={operation} type="submit">{label}</button>
  </form>;
}

export default async function AdminPlans({ searchParams }: { searchParams: Promise<{ message?: string; detail?: string }> }) {
  // Per request: subscriber counts compare payment periods with the current time.
  await connection();
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "billing.view");
  const canEdit = hasPermission(await myPlatformPermissions(supabase), "plans.manage");
  const [{ plans, error }, query] = await Promise.all([loadServicePlans(supabase), searchParams]);
  const now = new Date().toISOString();
  // Accounts whose plan period covers now, and whether any payment references the plan.
  const usage = await Promise.all(plans.map(async (plan) => {
    const [current, any] = await Promise.all([
      supabase.from("merchant_plan_payments").select("user_id").eq("plan", plan.code).eq("status", "approved").lte("valid_from", now).gt("valid_until", now),
      supabase.from("merchant_plan_payments").select("id", { count: "exact", head: true }).eq("plan", plan.code),
    ]);
    return { code: plan.code, subscribers: new Set((current.data ?? []).map((row) => row.user_id)).size, used: (any.count ?? 0) > 0 };
  }));
  const usageByCode = new Map(usage.map((entry) => [entry.code, entry]));
  const notice = query.message ? notices[query.message] : undefined;
  const onSale = plans.filter((plan) => plan.status === "active").length;

  const counts = { draft: 0, retired: 0 };
  for (const plan of plans) if (plan.status === "draft" || plan.status === "retired") counts[plan.status] += 1;
  const summary = [`${onSale} gói đang bán`, counts.draft && `${counts.draft} bản nháp`, counts.retired && `${counts.retired} ngừng bán`].filter(Boolean).join(" · ");

  return <main className="admin-content plans-page">
    <header className="plans-heading">
      <span aria-hidden="true">◇</span>
      <div><div className="dashboard-kicker">QUẢN LÝ KINH DOANH</div><h1 className="admin-page-title">Gói dịch vụ</h1><p>Tạo, định giá và mở bán gói cho chủ cửa hàng. {summary}.</p></div>
      {canEdit && <PlanDialog trigger="+ Tạo gói" triggerClassName="plan-primary-button" title="Tạo gói dịch vụ" note="Gói mới ở trạng thái Bản nháp: chủ quán chưa thấy cho tới khi bạn bấm “Mở bán”.">
        <PlanForm key={plans.length} />
      </PlanDialog>}
    </header>
    <p className="plans-notice"><span aria-hidden="true">i</span><span><b>Đổi giá an toàn:</b> quán đã trả tiền giữ nguyên thời hạn, thanh toán đang chờ giữ giá lúc tạo. Giá và chu kỳ mới áp dụng từ lần mua hoặc gia hạn tiếp theo. Gói đã có người mua chỉ ngừng bán được, không xóa được.</span></p>
    {notice && <Toast message={query.message === "failed" && query.detail ? `${notice.text} Mã lỗi cơ sở dữ liệu: ${query.detail.slice(0, 40)}` : notice.text} variant={notice.ok ? "success" : "error"} />}
    {error && <p className="admin-error" role="alert">Chưa tải được danh mục gói. Cần chạy migration 202611300007_service_plan_catalog.sql.</p>}

    {plans.length ? <div className="plans-grid">{plans.map((plan) => {
      const use = usageByCode.get(plan.code);
      const stats: [string, string][] = [
        ["Dùng thử", plan.trial_days ? `${plan.trial_days} ngày` : "Không"],
        ...limitFields.map(([key, label]): [string, string] => [label, plan[key] === null ? "Không giới hạn" : Number(plan[key]).toLocaleString("vi-VN")]),
      ];
      return <article className={`plan-card is-${plan.status}`} key={plan.code} id={`plan-${plan.code}`}>
        <header>
          <span className={`plan-status is-${plan.status}`}>{planStatusLabels[plan.status]}</span>
          <code title="Mã gói">{plan.code}</code>
        </header>
        <h3>{plan.name}</h3>
        <p className="plan-price"><strong>{formatPlanAmount(plan.price_vnd)}</strong> <span>{planPeriodLabel(plan.billing_months)}</span></p>
        <p className="plan-description">{plan.description || "Chưa có mô tả."}</p>
        <div className="plan-feature-tags">{plan.features.length ? plan.features.map((feature) => <span key={feature}>{planFeatureLabel(feature)}</span>) : <span className="is-empty">Không mở khóa tính năng trả phí</span>}</div>
        <div className="plan-subscribers"><b>{(use?.subscribers ?? 0).toLocaleString("vi-VN")}</b> tài khoản đang dùng</div>
        <dl className="plan-stats">{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <div className="plan-card-actions">
          {canEdit && <PlanDialog trigger="Chỉnh sửa" triggerClassName="plan-secondary-button" title={`Sửa ${plan.name}`} note="Giá và chu kỳ mới áp dụng từ lần mua hoặc gia hạn tiếp theo.">
            <PlanForm key={JSON.stringify(plan)} plan={plan} />
          </PlanDialog>}
          {plan.status !== "active" && <StatusButton code={plan.code} operation="publish" label={plan.status === "draft" ? "Mở bán" : "Mở bán lại"} />}
          {plan.status === "active" && <StatusButton code={plan.code} operation="retire" label="Ngừng bán" danger />}
          {plan.status === "retired" && !use?.used && <StatusButton code={plan.code} operation="draft" label="Chuyển về bản nháp" />}
          {canEdit && plan.status === "draft" && !use?.used && <details className="plan-delete-draft"><summary className="plan-delete">Xóa bản nháp</summary><form action={changeServicePlanStatus}><input type="hidden" name="code" value={plan.code} /><label><input type="checkbox" name="confirm_delete" value="yes" required /> Xác nhận xóa gói này</label><button className="plan-delete" name="operation" value="delete" type="submit">Xóa vĩnh viễn</button></form></details>}
        </div>
      </article>;
    })}</div> : !error && <div className="plans-empty">Chưa có gói nào. Bấm “+ Tạo gói” để tạo gói đầu tiên.</div>}
  </main>;
}
