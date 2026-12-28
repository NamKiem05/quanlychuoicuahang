"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { allowedStoreCategoryIds } from "@/lib/mvp-store-categories";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { refreshStorefront } from "@/lib/storefront-cache";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function assignStoreCategory(form: FormData) {
  const supabase = await createClient(); await requirePlatformPermission(supabase, "stores.manage");
  const storeId = String(form.get("store_id") ?? ""), categoryId = String(form.get("category_id") ?? "");
  if (!uuid.test(storeId)) redirect("/admin/stores");
  refreshStorefront(storeId);
  if (!uuid.test(categoryId)) redirect(`/admin/stores/${storeId}/edit?message=category-invalid`);
  // MVP: stores may only move to a food & drink category.
  let allowed: Set<string> | null;
  try { allowed = await allowedStoreCategoryIds(supabase); } catch { redirect(`/admin/stores/${storeId}/edit?message=category-failed`); }
  if (allowed && !allowed.has(categoryId)) redirect(`/admin/stores/${storeId}/edit?message=category-invalid`);
  const result = await supabase.rpc("admin_set_store_business_category", { target_store: storeId, target_category: categoryId });
  if (!result.error) await recordAdminActivity(supabase, "store.category", { type: "store", id: storeId, storeId }, { category: categoryId });
  revalidatePath(`/admin/stores/${storeId}`); revalidatePath(`/admin/stores/${storeId}/edit`); revalidatePath("/dashboard", "layout");
  redirect(`/admin/stores/${storeId}/edit?message=${result.error ? "category-failed" : "category-updated"}`);
}
