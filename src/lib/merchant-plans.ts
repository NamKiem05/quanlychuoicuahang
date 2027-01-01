import type { createClient } from "@/lib/supabase/server";

/**
 * Service plans live in public.service_plans (migration 202611300007) and are managed by
 * platform admins. This module holds the shared types, labels and the catalog loader.
 */

/** Paid features a plan can unlock; the database checks the same keys (store_plan_features). */
export const planFeatures = [
  { id: "promotions", label: "Tạo mã khuyến mãi" },
  { id: "custom_domains", label: "Kết nối tên miền riêng" },
  { id: "appearance", label: "Chỉnh sửa giao diện" },
  { id: "cash_shifts", label: "Đối soát ca và quản lý ca" },
  { id: "customers", label: "Quản lý khách hàng" },
  { id: "ai_menu_import", label: "Đọc thực đơn từ ảnh" },
  { id: "finance", label: "Quản lý lợi nhuận" },
  { id: "inventory", label: "Quản lý kho nguyên liệu" },
] as const;
export type PlanFeature = (typeof planFeatures)[number]["id"];
export const allPlanFeatures: PlanFeature[] = planFeatures.map((feature) => feature.id);

export function isPlanFeature(value: unknown): value is PlanFeature {
  return planFeatures.some((feature) => feature.id === value);
}
export function planFeatureLabel(feature: PlanFeature) {
  return planFeatures.find((item) => item.id === feature)?.label ?? feature;
}

export type PlanStatus = "draft" | "active" | "retired";
export const planStatusLabels: Record<PlanStatus, string> = { draft: "Bản nháp", active: "Đang bán", retired: "Ngừng bán" };

export type ServicePlan = {
  code: string;
  name: string;
  description: string;
  price_vnd: number;
  billing_months: number;
  trial_days: number;
  features: PlanFeature[];
  highlights: string[];
  product_limit: number | null;
  staff_limit: number | null;
  monthly_order_limit: number | null;
  status: PlanStatus;
  sort_order: number;
};

/** The lines a plan card lists: the admin's highlights (or the paid features), then the plan limits. */
export function planLines(plan: ServicePlan) {
  const lines = plan.highlights.length ? [...plan.highlights] : plan.features.map(planFeatureLabel);
  if (plan.product_limit !== null) lines.push(`Tối đa ${plan.product_limit.toLocaleString("vi-VN")} món`);
  if (plan.staff_limit !== null) lines.push(plan.staff_limit === 0 ? "Chỉ chủ quán quản lý" : `Tối đa ${plan.staff_limit.toLocaleString("vi-VN")} nhân viên`);
  if (plan.monthly_order_limit !== null) lines.push(`Tối đa ${plan.monthly_order_limit.toLocaleString("vi-VN")} đơn mỗi tháng`);
  return lines;
}

export const servicePlanFields =
  "code, name, description, price_vnd, billing_months, trial_days, features, highlights, product_limit, staff_limit, monthly_order_limit, status, sort_order";

/** Plan codes are lowercase slugs; the same rule as the database check. */
export function isPlanCode(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(value);
}

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Loads the catalog ordered for display. RLS shows drafts only to platform admins;
 * `onSale` keeps just the plans that can be bought now.
 */
export async function loadServicePlans(client: ServerClient, { onSale = false }: { onSale?: boolean } = {}) {
  let query = client.from("service_plans").select(servicePlanFields).order("sort_order").order("price_vnd");
  if (onSale) query = query.eq("status", "active");
  const { data, error } = await query;
  const plans = (data ?? []).map((plan) => ({
    ...plan,
    price_vnd: Number(plan.price_vnd),
    features: (plan.features ?? []).filter(isPlanFeature),
    highlights: plan.highlights ?? [],
  })) as ServicePlan[];
  return { plans, error };
}

export function planByCode(plans: ServicePlan[], code: unknown) {
  return plans.find((plan) => plan.code === code);
}

export function formatPlanAmount(amount: number) {
  return `${amount.toLocaleString("vi-VN")}₫`;
}

/** "/ tháng" or "/ 3 tháng". */
export function planPeriodLabel(months: number) {
  return months === 1 ? "/ tháng" : `/ ${months} tháng`;
}

/** Price per month, used to compare plans of different lengths (upgrade vs next period). */
export function monthlyPrice(plan: Pick<ServicePlan, "price_vnd" | "billing_months">) {
  return plan.price_vnd / plan.billing_months;
}

/** Names of the plans on sale that include the feature ("Gói Nâng cao"); null when every plan or none has it. */
export function planNoteFor(plans: ServicePlan[], feature: PlanFeature | undefined) {
  if (!feature) return null;
  const included = plans.filter((plan) => plan.features.includes(feature));
  return included.length && included.length < plans.length ? included.map((plan) => plan.name).join(", ") : null;
}
