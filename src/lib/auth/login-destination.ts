import type { SupabaseClient } from "@supabase/supabase-js";
import { twoFactorPath } from "./two-factor";

export function loginDestination(params: { get(name: string): string | null }) {
  const store = params.get("store") ?? "";
  if (store.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store)) {
    return { store, path: `/${store}?checkout=1` };
  }
  const next = params.get("next");
  if (next === "customer-orders") return { next, path: "/customer/orders" };
  if (next === "customer-account") return { next, path: "/customer/account" };
  if (next === "staff-invitations") return { next };
  return {};
}

export async function resolveLoginDestination(
  supabase: SupabaseClient,
  userId: string,
  destination: ReturnType<typeof loginDestination>,
  { supportWorkspace = false } = {},
) {
  // Password accepted but the account has an authenticator app: the code comes first, as store data
  // stays closed until then (growdesk_mfa_pending).
  const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!assurance.error && assurance.data.currentLevel === "aal1" && assurance.data.nextLevel === "aal2") {
    return twoFactorPath(destination.path ?? (destination.next === "staff-invitations" ? "/staff-invitations" : null));
  }
  if (destination.path) return destination.path;
  const signal = AbortSignal.timeout(20_000);
  const { data: access, error } = await supabase.rpc("platform_account_access").abortSignal(signal);
  if (error) return null;
  if (access === "admin_inactive" && supportWorkspace) {
    const support = await supabase.rpc("has_support_ticket_permission").abortSignal(signal);
    if (support.error) return null;
    return support.data === true ? "/admin/tickets" : "/admin";
  }
  if (access === "admin" || access === "admin_inactive") return "/admin";
  if (access !== "merchant") return null;
  if (destination.next === "staff-invitations") return "/staff-invitations";
  const membership = await supabase.from("store_members").select("store_id").eq("user_id", userId).limit(2).abortSignal(signal);
  if (membership.error) return null;
  return (membership.data?.length ?? 0) > 1 ? "/select-store" : "/dashboard";
}
