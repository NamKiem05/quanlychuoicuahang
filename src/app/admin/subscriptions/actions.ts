"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { refreshAllStorefronts } from "@/lib/storefront-cache";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Plan time given by an admin to a store's billing owner (compensation, extended trial, payment made
 * outside GrowDesk). admin_grant_plan_time checks the admin session, the plan and the limits again.
 */
export async function grantPlanTime(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "billing.manage");
  refreshAllStorefronts();
  const storeId = String(formData.get("store_id") ?? "");
  if (!uuid.test(storeId)) redirect("/admin/subscriptions");
  const path = `/admin/subscriptions/${storeId}`;
  const plan = String(formData.get("plan") ?? "");
  const rawDays = String(formData.get("days") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(plan) || !/^[1-9]\d{0,2}$/.test(rawDays) || Number(rawDays) > 365
    || reason.length < 3 || reason.length > 500) {
    redirect(`${path}?message=grant-invalid#tang-thoi-gian`);
  }
  const { error } = await supabase.rpc("admin_grant_plan_time", { p_store: storeId, p_plan: plan, p_days: Number(rawDays), p_reason: reason });
  if (error) {
    redirect(`${path}?message=${error.message.includes("billing owner") ? "grant-no-owner-failed" : error.message.includes("invalid") ? "grant-invalid" : "grant-failed"}#tang-thoi-gian`);
  }
  await recordAdminActivity(supabase, "plan.grant_time", { type: "store", id: storeId, storeId }, { plan, days: Number(rawDays), reason });
  revalidatePath(path);
  revalidatePath("/admin/subscriptions");
  revalidatePath("/admin/plan-payments");
  revalidatePath("/merchant-plan");
  redirect(`${path}?message=grant-done#tang-thoi-gian`);
}
