"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { isPlanCode, isPlanFeature } from "@/lib/merchant-plans";
import { recordAdminActivity } from "@/lib/admin/activity-log";

const back = (message: string, code?: string) => `/admin/plans?message=${message}${code ? `#plan-${code}` : ""}`;

function integer(value: FormDataEntryValue | null, min: number, max: number, optional = false) {
  const text = String(value ?? "").trim();
  if (!text && optional) return null;
  if (!/^-?\d+$/.test(text)) return NaN;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : NaN;
}

function refresh() {
  revalidatePath("/admin/plans");
  revalidatePath("/merchant-plan");
}

/** Creates a plan (as a draft) or updates one. The code is fixed once created. */
export async function saveServicePlan(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "plans.manage");
  const original = String(formData.get("original_code") ?? "");
  const code = original || String(formData.get("code") ?? "").trim().toLowerCase();
  if (!isPlanCode(code)) redirect(back("invalid-code"));

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const price = integer(formData.get("price_vnd"), 0, 100_000_000);
  const months = integer(formData.get("billing_months"), 1, 36);
  const trial = integer(formData.get("trial_days"), 0, 365);
  const sort = integer(formData.get("sort_order"), -1000, 1000);
  const limits = {
    product_limit: integer(formData.get("product_limit"), 0, 10_000_000, true),
    staff_limit: integer(formData.get("staff_limit"), 0, 10_000_000, true),
    monthly_order_limit: integer(formData.get("monthly_order_limit"), 0, 10_000_000, true),
  };
  const features = formData.getAll("features").map(String);
  const highlights = String(formData.get("highlights") ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (
    name.length < 2 || name.length > 100 || description.length > 1000 ||
    [price, months, trial, sort, ...Object.values(limits)].some((value) => Number.isNaN(value)) ||
    !features.every(isPlanFeature) || new Set(features).size !== features.length ||
    highlights.length > 12 || highlights.some((line) => line.length > 120)
  ) {
    redirect(back("invalid", original || undefined));
  }

  const data = {
    name, description, price_vnd: price, billing_months: months, trial_days: trial, sort_order: sort,
    features, highlights, ...limits, updated_at: new Date().toISOString(),
  };
  const result = original
    ? await supabase.from("service_plans").update(data).eq("code", original).select("code").maybeSingle()
    : await supabase.from("service_plans").insert({ code, ...data, status: "draft" }).select("code").maybeSingle();
  if (result.error?.code === "23505") redirect(back("code-taken"));
  // 23514: a plan on sale needs a price of at least 1.000₫ (checked by the database).
  if (result.error?.code === "23514") redirect(back("price-too-low", original || undefined));
  if (result.error || !result.data) redirect(back("failed", original || undefined));
  await recordAdminActivity(supabase, original ? "plan.update" : "plan.create", { type: "plan", id: code, label: name }, { price_vnd: price, billing_months: months });
  refresh();
  redirect(back(original ? "saved" : "created", code));
}

/**
 * publish (draft/retired → active), retire (active → retired), draft (back to draft) and delete.
 * A plan that has payments can only be retired: it may not return to draft (merchants would lose
 * its name) or be deleted (the payments reference it; the database also blocks this).
 */
export async function changeServicePlanStatus(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "plans.manage");
  const code = String(formData.get("code") ?? "");
  const operation = String(formData.get("operation") ?? "");
  if (!isPlanCode(code) || !["publish", "retire", "draft", "delete"].includes(operation)) redirect(back("invalid"));

  if (operation === "draft" || operation === "delete") {
    const used = await supabase.from("merchant_plan_payments").select("id", { count: "exact", head: true }).eq("plan", code);
    if (used.error) {
      console.error("Service plan usage check failed", { code, error: used.error.code, message: used.error.message });
      redirect(`${back("failed")}&detail=${encodeURIComponent(`usage-${used.error.code ?? "unknown"}`)}#plan-${code}`);
    }
    if ((used.count ?? 0) > 0) redirect(back("in-use", code));
  }
  if (operation === "delete" && formData.get("confirm_delete") !== "yes") redirect(back("invalid", code));

  const result = operation === "delete"
    ? await supabase.from("service_plans").delete().eq("code", code).eq("status", "draft").select("code").maybeSingle()
    : await supabase.from("service_plans")
      .update({ status: operation === "publish" ? "active" : operation === "retire" ? "retired" : "draft", updated_at: new Date().toISOString() })
      .eq("code", code).select("code").maybeSingle();
  if (result.error?.code === "23514") redirect(back("price-too-low", code));
  if (result.error?.code === "23503") redirect(back("in-use", code));
  if (result.error) {
    // Admin-only page: show the database error code so the cause can be found without server logs.
    console.error("Service plan status change failed", { code, operation, error: result.error.code, message: result.error.message });
    redirect(`${back("failed")}&detail=${encodeURIComponent(result.error.code ?? "unknown")}#plan-${code}`);
  }
  if (!result.data) {
    // Nothing matched: the plan is gone, or (for delete) it is no longer a draft.
    const current = await supabase.from("service_plans").select("status").eq("code", code).maybeSingle();
    redirect(back(!current.data ? "not-found" : operation === "delete" ? "not-draft" : "failed", current.data ? code : undefined));
  }
  await recordAdminActivity(supabase, `plan.${operation}`, { type: "plan", id: code });
  refresh();
  redirect(back(operation === "delete" ? "deleted" : "status-changed", operation === "delete" ? undefined : code));
}
