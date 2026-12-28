"use server";
import { requireFeature } from "@/lib/mvp-features";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { readThemeManifest, themeIdPattern } from "@/lib/theme-studio";
import { getMerchantContext } from "../data";
import { themePermissionLabels } from "@/lib/store-theme-menu";
import { refreshStorefront } from "@/lib/storefront-cache";

export async function saveThemeStaffPermissions(form:FormData){
  requireFeature("themeStudio");
 const {supabase,store,membership}=await getMerchantContext();
 if(!store||membership?.role!=="owner"||form.get("store")!==store.id)redirect("/dashboard");
 const member_id=String(form.get("member"));
 const capabilities=form.getAll("permission").map(String);
 if(!themeIdPattern.test(member_id)||capabilities.some(p=>!Object.hasOwn(themePermissionLabels,p)))back("invalid");
 if(capabilities.length&&!capabilities.includes("view"))capabilities.push("view");
 const result=await supabase.rpc("set_store_theme_staff_permissions",{shop:store.id,member_id,capabilities});
 if(result.error)back("failed");
 revalidatePath("/dashboard/staff");
 redirect("/dashboard/staff?message=theme-permissions-saved");
}

function back(message: string, section="overview"): never { redirect(`/dashboard/themes/${section}?message=${message}`); }

export async function autosaveStoreTheme(shop: string, theme: string, revision: number, value: unknown) {
  requireFeature("themeStudio");
  const config = readThemeManifest(value);
  if (!config || !themeIdPattern.test(theme) || !Number.isSafeInteger(revision) || revision < 0) return { error: "invalid" };
  const { supabase, store, membership } = await getMerchantContext();
  if (!store || store.id !== shop || !membership) return { error: "conflict" };
  const { error } = await supabase.rpc("save_store_theme", { shop, theme, expected_revision: revision, config, operation: "draft" });
  if (error) return { error: error.code === "40001" ? "conflict" : "unavailable" };
  return { revision: revision + 1 };
}

export async function manageStoreTheme(form: FormData) {
  requireFeature("themeStudio");
  const { supabase, store, membership } = await getMerchantContext();
  if (!store || !membership) redirect("/dashboard");
  const shop = store.id;
  refreshStorefront(shop);
  const theme = String(form.get("theme") ?? "");
  if (!themeIdPattern.test(theme) || form.get("store") !== shop) back("invalid");
  const operation = form.get("operation");
  if (operation === "claim") {
    const release = String(form.get("release") ?? "");
    if (!themeIdPattern.test(release)) back("invalid");
    const { data, error } = await supabase.rpc("claim_store_theme", { shop, theme, release });
    if (error) back("failed");
    revalidatePath("/dashboard/themes");
    back(data ? "pending" : "claimed","marketplace");
  }
  if (["activate","version","publish","restore"].includes(String(operation)) && form.get("confirm")!=="yes")back("invalid");
  if(operation==="restore"){
   const snapshot_id=String(form.get("snapshot")??"");
   const expected_revision=Number(form.get("revision"));
   if(!/^\d{1,18}$/.test(snapshot_id)||!Number.isSafeInteger(expected_revision)||expected_revision<0)back("invalid");
   const result=await supabase.rpc("restore_store_theme_configuration",{shop,theme,snapshot_id,expected_revision});
   if(result.error)back(result.error.code==="40001"?"conflict":"failed");
   revalidatePath("/dashboard/themes","layout");redirect("/dashboard/themes/versions?message=saved");
  }
  if (operation === "activate") {
    const { error } = await supabase.rpc("activate_store_theme", { shop, theme });
    if (error) back("failed");
  } else if (operation === "version") {
    const release = String(form.get("release") ?? "");
    const expected_revision = Number(form.get("revision"));
    if (!themeIdPattern.test(release) || !Number.isSafeInteger(expected_revision) || expected_revision < 0) back("invalid");
    const { data, error } = await supabase.rpc("apply_store_theme_release", { shop, theme, release, expected_revision });
    if (error) back(error.code === "40001" ? "conflict" : "failed");
    if (data?.status === "conflict") back("conflict");
    if (data?.status === "incompatible") back("incompatible_version");
    if (data?.status !== "success") back("failed");
  } else {
    const expected_revision = Number(form.get("revision"));
    if ((operation !== "draft" && operation !== "publish" && operation !== "reset" && operation !== "deactivate") || !Number.isSafeInteger(expected_revision)
      || expected_revision < 0 || ((operation === "reset" || operation === "deactivate") && form.get("confirm") !== "yes")) back("invalid");
    let config = null;
    if (operation === "draft") {
      try { config = readThemeManifest(JSON.parse(String(form.get("manifest") ?? ""))); } catch { back("invalid"); }
      if (!config) back("invalid");
    }
    const { error } = operation==="publish" ? await supabase.rpc("publish_store_theme_configuration",{shop,theme,expected_revision,release_note:String(form.get("note")??"")}) : await supabase.rpc("save_store_theme", { shop, theme, expected_revision, config, operation });
    if (error) back(error.code === "40001" ? "conflict" : "failed");
  }
  revalidatePath("/dashboard/themes");
  revalidatePath("/dashboard/themes","layout");
  revalidatePath(`/${store.slug}`);
  revalidatePath(`/store-host/${store.slug}`);
  back(operation === "draft" ? "saved" : "updated",operation==="deactivate"?"overview":"active");
}
