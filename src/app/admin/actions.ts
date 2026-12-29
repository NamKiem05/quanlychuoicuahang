"use server";
import { requireFeature } from "@/lib/mvp-features";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { resolveCname, resolveTxt } from "node:dns/promises";
import { recordAdminActivity } from "@/lib/admin/activity-log";
import { refreshAllStorefronts, refreshStorefront } from "@/lib/storefront-cache";
import { appVisibilities, cleanAppHideReason } from "@/lib/store-app-visibility";

function storeListRedirect(formData: FormData, message: string) {
  const params = new URLSearchParams({ message });
  const search = String(formData.get("filter_q") ?? "").trim().replace(/[^\p{L}\p{N}\s+.-]/gu, "").slice(0, 60).trim();
  const status = String(formData.get("filter_status") ?? "").trim();
  if (search) params.set("q", search);
  if (["draft", "active", "paused", "suspended"].includes(status)) params.set("status", status);
  const app = String(formData.get("filter_app") ?? "");
  if (appVisibilities.some((value) => value === app)) params.set("app", app);
  return "/admin/stores?" + params.toString();
}

export async function updateStoreStatus(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "stores.manage");
  refreshAllStorefronts();

  const storeId = String(formData.get("store_id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  if (!storeId || !["active", "paused", "suspended"].includes(status)) {
    redirect(storeListRedirect(formData, "invalid-status"));
  }

  const { error } = await supabase.rpc("admin_set_store_status", {
    requested_store_id: storeId,
    requested_status: status,
  });

  if (error) redirect(storeListRedirect(formData, "status-update-failed"));
  await recordAdminActivity(supabase, "store.status", { type: "store", id: storeId, storeId }, { to: status });
  revalidatePath("/admin");
  revalidatePath("/admin/stores");
  revalidatePath("/");
  redirect(storeListRedirect(formData, "status-updated"));
}

/** Hides a store from the customer app, or gives the choice back to its owner. Used by the list and the store's page. */
export async function setStoreAppHidden(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "stores.manage");
  const id = String(formData.get("store_id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) redirect("/admin/stores");
  const back = (message: string) => formData.get("return_to") === "detail" ? `/admin/stores/${id}?message=${message}` : storeListRedirect(formData, message);
  const hidden = formData.get("hidden") === "true";
  const reason = hidden ? cleanAppHideReason(formData.get("reason")) : null;
  if (hidden && !reason) redirect(back("app-reason-invalid"));

  const { error } = await supabase.rpc("admin_set_store_app_hidden", { p_store_id: id, p_hidden: hidden, p_reason: reason });
  if (error) redirect(back("app-visibility-failed"));
  if (hidden) await recordAdminActivity(supabase, "store.app_hide", { type: "store", id, storeId: id }, { reason });
  else await recordAdminActivity(supabase, "store.app_release", { type: "store", id, storeId: id });
  refreshStorefront(id);
  revalidatePath("/admin/stores");
  revalidatePath(`/admin/stores/${id}`);
  redirect(back(hidden ? "app-hidden" : "app-released"));
}

export async function updateAdminStoreProfile(formData: FormData) {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "stores.manage");
  refreshAllStorefronts();
  const id = String(formData.get("store_id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) redirect("/admin/stores");
  const name = String(formData.get("name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const address = String(formData.get("address") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (name.length < 2 || name.length > 120 || phone.length > 30 || address.length > 255 || description.length > 2000) redirect(`/admin/stores/${id}/edit?message=invalid`);
  const { data, error } = await supabase.from("stores").update({ name, phone: phone || null, address: address || null, description }).eq("id", id).select("id, slug").maybeSingle();
  if (error || !data) redirect(`/admin/stores/${id}/edit?message=failed`);
  await recordAdminActivity(supabase, "store.update", { type: "store", id, label: name, storeId: id }, { fields: ["name", "phone", "address", "description"] });
  revalidatePath("/admin/stores");
  revalidatePath(`/admin/stores/${id}`);
  revalidatePath(`/${data.slug}`);
  redirect(`/admin/stores/${id}?message=updated`);
}

export async function deleteAdminStore(formData: FormData) {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (isAdmin !== true) redirect("/admin");
  refreshAllStorefronts();
  const id = String(formData.get("store_id") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) redirect("/admin/stores");
  const { error } = await supabase.rpc("admin_delete_empty_store", { requested_store_id: id, confirmation_name: String(formData.get("confirmation_name") ?? "") });
  const deletedName = String(formData.get("confirmation_name") ?? "").slice(0, 120);
  if (error) redirect(`/admin/stores/${id}/delete?message=${error.code === "23503" ? "has-records" : error.code === "22023" ? "confirmation" : "failed"}`);
  revalidatePath("/admin");
  revalidatePath("/admin/stores");
  await recordAdminActivity(supabase, "store.delete", { type: "store", id, label: deletedName });
  revalidatePath("/", "layout");
  redirect("/admin/stores?message=store-deleted");
}

/**
 * Platform admin decision on a review. "hide" / "keep" answer a store's report (hide also sets the
 * report as upheld); "show" puts a hidden review back. Stores cannot hide reviews themselves.
 */
export async function updateAdminReviewStatus(formData: FormData) {
  requireFeature("reviews");
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  refreshAllStorefronts();

  const reviewId = String(formData.get("review_id") ?? "").trim();
  const decision = String(formData.get("decision") ?? "").trim();
  const view = String(formData.get("view") ?? "").trim() === "all" ? "&view=all" : "";
  if (!reviewId || !["hide", "keep", "show"].includes(decision)) {
    redirect(`/admin/reviews?message=invalid-review-status${view}`);
  }

  const { data: current } = await supabase.from("reviews").select("report_status").eq("id", reviewId).maybeSingle();
  const reported = current?.report_status === "pending";
  const update = decision === "hide"
    ? { status: "hidden", ...(reported ? { report_status: "upheld", report_resolved_at: new Date().toISOString() } : {}) }
    : decision === "keep"
      ? { report_status: "dismissed", report_resolved_at: new Date().toISOString() }
      : { status: "published" };

  const { data: review, error } = await supabase
    .from("reviews")
    .update(update)
    .eq("id", reviewId)
    .select("id")
    .maybeSingle();

  if (error || !review) redirect(`/admin/reviews?message=review-status-failed${view}`);
  await recordAdminActivity(supabase, `review.${decision}`, { type: "review", id: reviewId });
  revalidatePath("/admin");
  revalidatePath("/admin/reviews");
  revalidatePath("/", "layout");
  redirect(`/admin/reviews?message=review-status-updated${view}`);
}

export async function removeAdminStoreDomain(formData: FormData) {
  requireFeature("customDomains");
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "system.manage");

  const domainId = String(formData.get("domain_id") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(domainId)) {
    redirect("/admin/domains?message=invalid-domain");
  }

  const { data: deletedDomain, error } = await supabase
    .from("store_domains")
    .delete()
    .eq("id", domainId)
    .select("id")
    .maybeSingle();

  if (error || !deletedDomain) redirect("/admin/domains?message=domain-remove-failed");
  await recordAdminActivity(supabase, "domain.remove", { type: "domain", id: domainId });
  revalidatePath("/admin/domains");
  revalidatePath("/dashboard/domains");
  redirect("/admin/domains?message=domain-removed");
}

export type AdminDomainCheck = { txt?: string; cname?: string; message?: string; success?: boolean };

export async function checkAdminDomain(domainId: string, _previous: AdminDomainCheck): Promise<AdminDomainCheck> {
  requireFeature("customDomains");
  void _previous;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const { data: allowed } = await supabase.rpc("has_platform_permission", { permission: "system.manage" });
  if (!claims?.claims?.sub || allowed !== true) return { message: "Không có quyền kiểm tra tên miền." };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(domainId)) return { message: "Tên miền không hợp lệ." };
  const { data: domain, error } = await supabase.from("store_domains").select("id, hostname, domain_type, verification_token, verification_status").eq("id", domainId).maybeSingle();
  if (error || !domain || domain.domain_type !== "custom") return { message: "Không tìm thấy tên miền riêng." };
  const target = (process.env.STORE_DOMAIN_CNAME_TARGET ?? "").trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0].replace(/:\d+$/, "").replace(/\.+$/, "").toLowerCase();
  if (!target) return { message: "Máy chủ chưa cấu hình STORE_DOMAIN_CNAME_TARGET." };
  const timeout = <T,>(promise: Promise<T>) => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), 5000);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (reason) => { clearTimeout(timer); reject(reason); });
  });
  const [txt, cname] = await Promise.allSettled([timeout(resolveTxt(`_foodgo-verification.${domain.hostname}`)), timeout(resolveCname(domain.hostname))]);
  const txtOk = txt.status === "fulfilled" && txt.value.some((record) => record.join("") === `foodgo-verify=${domain.verification_token}`);
  const cnameOk = cname.status === "fulfilled" && cname.value.some((record) => record.replace(/\.+$/, "").toLowerCase() === target);
  const result: AdminDomainCheck = {
    txt: txtOk ? "TXT xác minh khớp" : txt.status === "rejected" ? "Không truy vấn được TXT hoặc chưa có bản ghi" : "TXT chưa khớp",
    cname: cnameOk ? "CNAME trỏ đúng đích" : cname.status === "rejected" ? "Không truy vấn được CNAME hoặc chưa có bản ghi" : "CNAME chưa trỏ đúng đích",
  };
  if (!txtOk || !cnameOk) return { ...result, message: "Chưa đủ điều kiện xác minh. Kết quả này không tự thay đổi trạng thái đã lưu." };
  if (domain.verification_status !== "verified") {
    try {
      const { data: updated, error: updateError } = await createAdminClient().from("store_domains").update({ verification_status: "verified" }).eq("id", domain.id).eq("hostname", domain.hostname).eq("verification_token", domain.verification_token).select("id").maybeSingle();
      if (updateError || !updated) return { ...result, message: "DNS hợp lệ nhưng không cập nhật được trạng thái xác minh." };
    } catch { return { ...result, message: "DNS hợp lệ nhưng máy chủ chưa thể cập nhật trạng thái xác minh." }; }
  }
  await recordAdminActivity(supabase, "domain.verify", { type: "domain", id: domain.id, label: domain.hostname });
  revalidatePath("/admin/domains");
  revalidatePath("/dashboard/domains");
  return { ...result, success: true, message: "DNS hợp lệ và tên miền đã được xác minh. HTTPS cần được cấu hình riêng tại hosting." };
}

