import type { ReactNode } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { myPlatformPermissions, requirePlatformPermission } from "@/lib/platform-account";
import { hasPermission } from "@/lib/platform-permissions";
import { formatPlanAmount, loadServicePlans, planFeatureLabel, planFeatures, planPeriodLabel, planStatusLabels, type ServicePlan } from "@/lib/merchant-plans";
import { changeServicePlanStatus, saveServicePlan } from "./actions";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import SidebarIcon from "@/components/ui/sidebar-icon";
import FormDialog from "../form-dialog";
import "../admin-list.css";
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

const statusTones: Record<ServicePlan["status"], string> = { draft: " ui-badge-warning", active: " ui-badge-success", retired: "" };

function PlanForm({ plan }: { plan?: ServicePlan }) {
  return <form action={saveServicePlan}>
    <div className="ui-dialog-body al-dialog-form">
      {plan && <input type="hidden" name="original_code" value={plan.code} />}
      <div className="ui-form-grid">
        <label className="ui-field"><span className="ui-required">Tên gói</span><input className="ui-input" name="name" required minLength={2} maxLength={100} defaultValue={plan?.name} placeholder="Ví dụ: Gói Chuyên nghiệp" /></label>
        {plan
          ? <label className="ui-field">Mã gói<input className="ui-input" value={plan.code} readOnly aria-readonly="true" /></label>
          : <label className="ui-field"><span className="ui-required">Mã gói</span><input className="ui-input" name="code" required pattern="[a-z0-9][a-z0-9\-]{1,39}" maxLength={40} placeholder="chuyen-nghiep" title="Chữ thường không dấu, số và dấu gạch ngang, 2 đến 40 ký tự" /><span className="ui-hint">Không đổi được sau khi tạo</span></label>}
        <label className="ui-field"><span className="ui-required">Giá</span><span className="ui-group" data-align="end"><input type="number" name="price_vnd" min="0" max="100000000" step="1000" required defaultValue={plan?.price_vnd ?? 99000} /><span>₫</span></span></label>
        <label className="ui-field"><span className="ui-required">Chu kỳ</span><span className="ui-group" data-align="end"><input type="number" name="billing_months" min="1" max="36" required defaultValue={plan?.billing_months ?? 1} /><span>tháng</span></span></label>
        <label className="ui-field"><span className="ui-required">Dùng thử</span><span className="ui-group" data-align="end"><input type="number" name="trial_days" min="0" max="365" required defaultValue={plan?.trial_days ?? 0} /><span>ngày</span></span><span className="ui-hint">Mỗi tài khoản một lần, không cần chuyển khoản</span></label>
        <label className="ui-field"><span className="ui-required">Thứ tự hiển thị</span><input className="ui-input" type="number" name="sort_order" min="-1000" max="1000" required defaultValue={plan?.sort_order ?? 100} /><span className="ui-hint">Số nhỏ đứng trước</span></label>
        <label className="ui-field ui-span-full">Mô tả ngắn<textarea className="ui-textarea" name="description" maxLength={1000} rows={2} defaultValue={plan?.description} placeholder="Hiện dưới tên gói ở trang chọn gói" /></label>
        <label className="ui-field ui-span-full">Điểm nổi bật hiển thị cho khách<textarea className="ui-textarea" name="highlights" rows={4} defaultValue={plan?.highlights.join("\n")} placeholder={"Website riêng\nQuản lý thực đơn\nTạo mã khuyến mãi"} /><span className="ui-hint">Mỗi dòng một ý, tối đa 12 dòng</span></label>
      </div>
      <fieldset className="al-fieldset">
        <legend>Tính năng mở khóa</legend>
        <div className="al-checks">
          {planFeatures.map((feature) => <label className="al-check" key={feature.id}><input type="checkbox" name="features" value={feature.id} defaultChecked={plan?.features.includes(feature.id)} /><span>{feature.label}</span></label>)}
        </div>
      </fieldset>
      <fieldset className="al-fieldset">
        <legend>Giới hạn</legend>
        <p className="ui-note">Để trống nếu không giới hạn. Khi đạt giới hạn, quán không thêm được món hay mời thêm nhân viên, và khách không đặt được đơn mới tới hết tháng (đơn bị từ chối hoặc hủy không tính). Đơn và món đã có không bị ảnh hưởng.</p>
        <div className="ui-form-grid al-form-3">{limitFields.map(([key, label]) => <label className="ui-field" key={key}>{label}<input className="ui-input" type="number" name={key} min="0" max="10000000" defaultValue={plan?.[key] ?? ""} placeholder="Không giới hạn" /></label>)}</div>
      </fieldset>
    </div>
    <div className="ui-dialog-actions"><button className="ui-btn ui-btn-primary" type="submit">{plan ? "Lưu thay đổi" : "Tạo bản nháp"}</button></div>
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
  const summary = [`${onSale} gói đang bán`, counts.draft && `${counts.draft} bản nháp`, counts.retired && `${counts.retired} ngừng bán`].filter(Boolean).join(", ");

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div><h1>Gói dịch vụ</h1><p className="ui-page-meta">Tạo, định giá và mở bán gói cho chủ cửa hàng. {summary}.</p></div>
      {canEdit && <div className="ui-page-actions"><FormDialog wide trigger={<><SidebarIcon name="plus" />Tạo gói</>} triggerClassName="ui-btn ui-btn-primary" title="Tạo gói dịch vụ" note="Gói mới là bản nháp: chủ quán chưa thấy cho tới khi bạn bấm “Mở bán”.">
        <PlanForm key={plans.length} />
      </FormDialog></div>}
    </header>
    {notice && <Toast message={query.message === "failed" && query.detail ? `${notice.text} Mã lỗi cơ sở dữ liệu: ${query.detail.slice(0, 40)}` : notice.text} variant={notice.ok ? "success" : "error"} />}
    {error && <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được danh mục gói. Cần chạy migration 202611300007_service_plan_catalog.sql.</p>}

    {plans.length ? <section className="pl-grid" aria-label="Danh sách gói">{plans.map((plan) => {
      const use = usageByCode.get(plan.code);
      const stats: [string, string][] = [
        ["Tài khoản đang dùng", (use?.subscribers ?? 0).toLocaleString("vi-VN")],
        ["Dùng thử", plan.trial_days ? `${plan.trial_days} ngày` : "Không"],
        ...limitFields.map(([key, label]): [string, string] => [label, plan[key] === null ? "Không giới hạn" : Number(plan[key]).toLocaleString("vi-VN")]),
      ];
      const status = (operation: string, button: ReactNode) => <form action={changeServicePlanStatus} key={operation}><input type="hidden" name="code" value={plan.code} />{button}</form>;
      return <article className="ui-card pl-card" key={plan.code} id={`plan-${plan.code}`}>
        <div className="pl-top"><div><h2>{plan.name}</h2><small>Mã {plan.code}</small></div><span className={`ui-badge${statusTones[plan.status]}`}>{planStatusLabels[plan.status]}</span></div>
        <p className="pl-price"><strong>{formatPlanAmount(plan.price_vnd)}</strong> {planPeriodLabel(plan.billing_months)}</p>
        <p>{plan.description || "Chưa có mô tả."}</p>
        <div className="al-badges">{plan.features.length ? plan.features.map((feature) => <span className="ui-badge" key={feature}>{planFeatureLabel(feature)}</span>) : <span className="al-muted ui-note">Không mở khóa tính năng trả phí</span>}</div>
        <dl className="al-fields pl-facts">{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {canEdit && <div className="pl-actions">
          <FormDialog wide trigger="Chỉnh sửa" label={`Chỉnh sửa ${plan.name}`} triggerClassName="ui-btn ui-btn-sm" title={`Sửa ${plan.name}`} note="Giá và chu kỳ mới áp dụng từ lần mua hoặc gia hạn tiếp theo.">
            <PlanForm key={JSON.stringify(plan)} plan={plan} />
          </FormDialog>
          {plan.status !== "active" && status("publish", <button className="ui-btn ui-btn-sm ui-btn-outline" name="operation" value="publish" type="submit">{plan.status === "draft" ? "Mở bán" : "Mở bán lại"}</button>)}
          {plan.status === "active" && status("retire", <ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" name="operation" value="retire" danger message={`Ngừng bán ${plan.name}? Chủ quán không mua mới hay gia hạn được gói này. Quán đang dùng vẫn dùng tới hết hạn.`}>Ngừng bán</ConfirmSubmit>)}
          {plan.status === "retired" && !use?.used && status("draft", <button className="ui-btn ui-btn-sm" name="operation" value="draft" type="submit">Chuyển về bản nháp</button>)}
          {plan.status === "draft" && !use?.used && status("delete", <><input type="hidden" name="confirm_delete" value="yes" /><ConfirmSubmit className="ui-btn ui-btn-sm ui-btn-danger-quiet" name="operation" value="delete" danger message={`Xóa bản nháp ${plan.name}? Bản nháp bị xóa vĩnh viễn, không lấy lại được.`}>Xóa bản nháp</ConfirmSubmit></>)}
        </div>}
      </article>;
    })}</section> : !error && <section className="ui-card"><div className="ui-empty"><b>Chưa có gói nào</b><p>Tạo gói đầu tiên để chủ cửa hàng chọn khi đăng ký.</p></div></section>}
    <p className="ui-note"><b>Đổi giá an toàn:</b> quán đã trả tiền giữ nguyên thời hạn, thanh toán đang chờ giữ giá lúc tạo. Giá và chu kỳ mới áp dụng từ lần mua hoặc gia hạn tiếp theo. Gói đã có người mua chỉ ngừng bán được, không xóa được.</p>
  </main>;
}
