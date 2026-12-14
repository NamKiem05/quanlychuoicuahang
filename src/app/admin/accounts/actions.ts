"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlatformPermission } from "@/lib/platform-account";
import { accountsHref, parseAccountFilters } from "./filters";
import { recordAdminActivity } from "@/lib/admin/activity-log";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type AdminClient = ReturnType<typeof createAdminClient>;
type AuditAction = "created" | "profile_updated" | "suspended" | "reactivated" | "mfa_removed" | "email_changed";

/** The signed-in platform admin doing the action (redirects away anyone else). */
async function adminActor() {
  const supabase = await createClient();
  const id = await requirePlatformPermission(supabase, "accounts.manage");
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : null;
  return { id, email };
}

/**
 * The target account when it is a regular one: platform admins and dedicated staff accounts are
 * managed under Quản trị viên. `user` is null when it is protected or cannot be read.
 */
async function regularAccount(userId: string): Promise<{ admin: AdminClient; user: User | null; protectedAccount: boolean }> {
  const admin = createAdminClient();
  const [role, auth] = await Promise.all([
    admin.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle(),
    admin.auth.admin.getUserById(userId),
  ]);
  if (role.error || auth.error || !auth.data.user) return { admin, user: null, protectedAccount: false };
  const protectedAccount = Boolean(role.data) || auth.data.user.app_metadata?.account_kind === "platform_admin";
  return { admin, user: protectedAccount ? null : auth.data.user, protectedAccount };
}

/** Records an admin action. The action already happened, so a failed write is only reported in the server log. */
async function logAccountAction(admin: AdminClient, actor: { id: string; email: string | null }, target: { id: string; email?: string | null }, action: AuditAction) {
  const { error } = await admin.from("admin_account_audit").insert({
    actor_id: actor.id, actor_email: actor.email?.toLowerCase() ?? null,
    target_user_id: target.id, target_email: target.email?.toLowerCase() ?? null,
    action,
  });
  if (error) console.error("admin_account_audit insert failed", action, error.code);
  await recordAdminActivity(await createClient(), `account.${activityNames[action]}`, { type: "account", id: target.id, label: target.email ?? null });
}

const activityNames: Record<AuditAction, string> = {
  created: "create", profile_updated: "update", suspended: "lock", reactivated: "unlock", mfa_removed: "remove_two_factor", email_changed: "change_email",
};

/** Where an account action returns to: the account page, or the list with its filters and page. */
function resultHref(formData: FormData, userId: string, message: string) {
  if (formData.get("return_to") === "detail" && uuidPattern.test(userId)) return `/admin/accounts/${userId}?message=${message}`;
  const filters = parseAccountFilters({
    q: formData.get("filter_q"),
    status: formData.get("filter_status"),
    role: formData.get("filter_role"),
    sort: formData.get("filter_sort"),
  });
  const page = Number(formData.get("filter_page"));
  return accountsHref(filters, { message, page: Number.isSafeInteger(page) && page > 1 && page <= 100_000 ? page : 1 });
}

export async function createMerchantAccount(formData: FormData) {
  const actor = await adminActor();
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (name.length < 2 || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || phone.length > 30 || password.length < 8 || password.length > 128) redirect("/admin/accounts/new?message=invalid");
  let created: string | null = null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: false, app_metadata: { created_by_platform_admin: true }, user_metadata: { display_name: name, phone } });
    if (!error && data.user) {
      created = data.user.id;
      await logAccountAction(admin, actor, { id: created, email }, "created");
    }
  } catch { /* Report a generic error without exposing service configuration. */ }
  if (!created) redirect("/admin/accounts/new?message=failed");
  revalidatePath("/admin/accounts");
  redirect(`/admin/accounts/${created}?message=created`);
}

export async function updateAccountProfile(formData: FormData) {
  const actor = await adminActor();
  const id = String(formData.get("user_id") ?? "");
  if (!uuidPattern.test(id)) redirect("/admin/accounts");
  const name = String(formData.get("name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  if (name.length < 2 || name.length > 120 || phone.length > 30) redirect(`/admin/accounts/${id}?message=invalid`);
  let saved = false;
  try {
    const { admin, user } = await regularAccount(id);
    if (user) {
      const { error } = await admin.from("profiles").upsert({ id, display_name: name, phone: phone || null });
      saved = !error;
      if (saved) await logAccountAction(admin, actor, user, "profile_updated");
    }
  } catch { /* Keep failures generic. */ }
  if (!saved) redirect(`/admin/accounts/${id}?message=failed`);
  revalidatePath("/admin/accounts");
  revalidatePath(`/admin/accounts/${id}`);
  redirect(`/admin/accounts/${id}?message=updated`);
}

export async function setAccountAccessStatus(formData: FormData) {
  const actor = await adminActor();
  const userId = String(formData.get("user_id") ?? "").trim();
  const action = String(formData.get("account_action") ?? "").trim();
  if (!uuidPattern.test(userId) || !["suspend", "reactivate"].includes(action)) {
    redirect(resultHref(formData, userId, "invalid-account-action"));
  }
  if (action === "suspend" && userId === actor.id) redirect(resultHref(formData, userId, "account-self-protected"));

  const { admin, user, protectedAccount } = await regularAccount(userId);
  if (protectedAccount) redirect(resultHref(formData, userId, "account-admin-protected"));
  if (!user) redirect(resultHref(formData, userId, "account-update-failed"));

  const { error } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: action === "suspend" ? "876000h" : "none",
  });
  if (error) redirect(resultHref(formData, userId, "account-update-failed"));
  await logAccountAction(admin, actor, user, action === "suspend" ? "suspended" : "reactivated");

  revalidatePath("/admin/accounts");
  revalidatePath(`/admin/accounts/${userId}`);
  revalidatePath("/admin");
  redirect(resultHref(formData, userId, action === "suspend" ? "account-suspended" : "account-reactivated"));
}

/**
 * Removes the authenticator app(s) of a store account whose owner lost the phone, so they can sign in
 * with the password again (202612140004). Only after the admin has called the registered phone number
 * and confirmed the account holder; every removal is written to admin_account_audit.
 */
export async function removeAccountTwoFactor(formData: FormData) {
  const actor = await adminActor();
  const userId = String(formData.get("user_id") ?? "").trim();
  if (!uuidPattern.test(userId)) redirect(resultHref(formData, userId, "invalid-account-action"));

  const { admin, user, protectedAccount } = await regularAccount(userId);
  if (protectedAccount) redirect(resultHref(formData, userId, "account-admin-protected"));
  if (!user) redirect(resultHref(formData, userId, "account-update-failed"));

  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
  if (error || !data) redirect(resultHref(formData, userId, "account-update-failed"));
  if (data.factors.length === 0) redirect(resultHref(formData, userId, "account-mfa-none"));
  for (const factor of data.factors) {
    const removed = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId });
    if (removed.error) redirect(resultHref(formData, userId, "account-update-failed"));
  }
  await logAccountAction(admin, actor, user, "mfa_removed");

  revalidatePath(`/admin/accounts/${userId}`);
  redirect(resultHref(formData, userId, "account-mfa-removed"));
}

/**
 * Sets a new sign-in email for a store account whose owner lost the old mailbox (202612140005).
 * Only after the admin has called the registered phone number and confirmed the account holder (the
 * form makes them tick that). The new email is confirmed at once, every device is signed out, and the
 * owner then uses "Quên mật khẩu" with the new email. The audit row keeps the old email.
 */
export async function changeAccountEmail(formData: FormData) {
  const actor = await adminActor();
  const userId = String(formData.get("user_id") ?? "").trim();
  const email = String(formData.get("new_email") ?? "").trim().toLowerCase();
  if (!uuidPattern.test(userId)) redirect("/admin/accounts");
  const back = (message: string) => `/admin/accounts/${userId}?message=${message}`;
  if (formData.get("identity_checked") !== "on") redirect(back("email-change-unconfirmed"));
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect(back("email-change-invalid"));

  const { admin, user, protectedAccount } = await regularAccount(userId);
  if (protectedAccount) redirect(back("account-admin-protected"));
  if (!user) redirect(back("account-update-failed"));
  if (user.email?.toLowerCase() === email) redirect(back("email-change-same"));
  const inUse = await admin.rpc("admin_email_in_use", { target_email: email, except_user: userId });
  if (inUse.error) redirect(back("account-update-failed"));
  if (inUse.data === true) redirect(back("email-change-taken"));

  const { error } = await admin.auth.admin.updateUserById(userId, { email, email_confirm: true });
  if (error) redirect(back(error.code === "email_exists" ? "email-change-taken" : "account-update-failed"));
  const revoked = await admin.rpc("admin_revoke_user_sessions", { target_user: userId });
  if (revoked.error) console.error("admin_revoke_user_sessions failed", revoked.error.code);
  await logAccountAction(admin, actor, user, "email_changed");

  revalidatePath("/admin/accounts");
  revalidatePath(`/admin/accounts/${userId}`);
  redirect(back(revoked.error ? "email-changed-sessions-kept" : "email-changed"));
}
