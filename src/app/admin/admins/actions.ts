"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformAdminAccess } from "@/lib/platform-account";
import { recordAdminActivity } from "@/lib/admin/activity-log";

function adminsRedirect(message: string) {
  return "/admin/admins?message=" + encodeURIComponent(message);
}
function rolesRedirect(message: string) { return "/admin/roles?message=" + encodeURIComponent(message); }

async function requirePlatformAdmin() {
  const supabase = await createClient();
  const userId = await requirePlatformAdminAccess(supabase);
  return { userId, supabase, adminClient: createAdminClient() };
}

async function getProvisioningAdmin() {
  const { supabase, adminClient } = await requirePlatformAdmin();
  const { data: access } = await supabase.rpc("platform_account_access");
  if (access !== "admin") redirect(adminsRedirect("admin-separation-required"));
  return { supabase, adminClient };
}

function readAdminEmail(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLocaleLowerCase("en-US");
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

function refreshAdminLists() {
  revalidatePath("/admin/admins");
  revalidatePath("/admin/accounts");
  revalidatePath("/admin/roles");
  revalidatePath("/admin");
}

export async function grantPlatformAdmin(formData: FormData) {
  const { supabase, adminClient } = await getProvisioningAdmin();
  const email = readAdminEmail(formData);
  if (!email) redirect(rolesRedirect("admin-invalid-email"));
  let matchedUser: { id: string; app_metadata: Record<string, unknown> } | null = null;
  let page = 1;
  while (!matchedUser) {
    const result = await adminClient.auth.admin.listUsers({ page, perPage: 1000 });
    if (result.error) redirect(rolesRedirect("admin-list-failed"));
    matchedUser = result.data.users.find((user) => user.email?.toLocaleLowerCase("en-US") === email) ?? null;
    if (matchedUser || !result.data.nextPage || result.data.nextPage <= page) break;
    page = result.data.nextPage;
  }
  if (!matchedUser) redirect(rolesRedirect("admin-user-not-found"));
  if (matchedUser.app_metadata.account_kind !== "platform_admin") redirect(rolesRedirect("admin-merchant-account-invalid"));
  const { error } = await adminClient.from("platform_admins").insert({ user_id: matchedUser.id });
  if (error?.code === "23505") redirect(rolesRedirect("admin-already-admin"));
  if (error?.message?.includes("scoped_role_must_be_removed")) redirect(rolesRedirect("remove-scoped-first"));
  if (error?.message === "dedicated_admin_account_required") redirect(rolesRedirect("admin-merchant-account-invalid"));
  if (error) redirect(rolesRedirect("admin-grant-failed"));
  await recordAdminActivity(supabase, "staff.grant_admin", { type: "staff", id: matchedUser.id, label: email });
  refreshAdminLists();
  redirect(rolesRedirect("admin-granted"));
}

/**
 * Gives a staff account one role, or removes it (empty role). The database checks that the caller is
 * a full admin, that the account is a dedicated staff account without full admin access, and records
 * the change in platform_staff_role_audit.
 */
export async function assignStaffRole(formData: FormData) {
  const { supabase } = await requirePlatformAdmin();
  const targetId = String(formData.get("user_id") ?? "");
  const role = String(formData.get("role") ?? "");
  const back = (message: string) => `/admin/admins/${targetId}?message=${message}`;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) redirect(adminsRedirect("admin-invalid-target"));
  if (role && !/^[a-z]+(_[a-z]+)*$/.test(role)) redirect(back("role-invalid"));
  const result = await supabase.rpc("assign_platform_staff_role", { target_user: targetId, role: role || null });
  if (result.error) {
    redirect(back(result.error.code === "PGRST202" ? "role-migration" : result.error.message.includes("full admin") ? "role-full-admin" : result.error.message.includes("invalid") ? "role-invalid" : "role-failed"));
  }
  await recordAdminActivity(supabase, "staff.role", { type: "staff", id: targetId }, { to: role || "(gỡ vai trò)" });
  refreshAdminLists();
  revalidatePath(`/admin/admins/${targetId}`);
  redirect(back(role ? "role-assigned" : "role-removed"));
}

export async function revokePlatformAdmin(formData: FormData) {
  const { userId: actorId, supabase, adminClient } = await requirePlatformAdmin();
  const targetId = String(formData.get("user_id") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
    redirect(adminsRedirect("admin-invalid-target"));
  }
  if (targetId === actorId) redirect(adminsRedirect("admin-self-protected"));

  const { data: administrators, error: listError } = await adminClient.from("platform_admins").select("user_id");
  if (listError) redirect(adminsRedirect("admin-revoke-failed"));
  if (!(administrators ?? []).some((administrator) => administrator.user_id === targetId)) {
    redirect(adminsRedirect("admin-not-found"));
  }
  if ((administrators ?? []).length <= 1) redirect(adminsRedirect("admin-last-protected"));

  const { data: removedAdmin, error } = await adminClient
    .from("platform_admins")
    .delete()
    .eq("user_id", targetId)
    .select("user_id")
    .maybeSingle();
  if (error || !removedAdmin) redirect(adminsRedirect("admin-revoke-failed"));
  await recordAdminActivity(supabase, "staff.revoke_admin", { type: "staff", id: targetId });

  revalidatePath("/admin/admins");
  revalidatePath("/admin/accounts");
  revalidatePath("/admin");
  redirect(adminsRedirect("admin-revoked"));
}

export async function updatePlatformAdminProfile(formData: FormData) {
  const { supabase, adminClient } = await requirePlatformAdmin();
  const targetId = String(formData.get("user_id") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) redirect(adminsRedirect("admin-invalid-target"));
  if (name.length < 2 || name.length > 120 || phone.length > 30) redirect(`/admin/admins/${targetId}?message=invalid`);
  const { data: user, error: userError } = await adminClient.auth.admin.getUserById(targetId);
  if (userError || !user.user || user.user.app_metadata?.account_kind !== "platform_admin") redirect(`/admin/admins/${targetId}?message=failed`);
  const { error } = await adminClient.from("profiles").upsert({ id: targetId, display_name: name, phone: phone || null });
  if (error) redirect(`/admin/admins/${targetId}?message=failed`);
  await recordAdminActivity(supabase, "staff.update", { type: "staff", id: targetId, label: user.user.email ?? name });
  refreshAdminLists();
  revalidatePath(`/admin/admins/${targetId}`);
  redirect(`/admin/admins/${targetId}?message=updated`);
}
