import { redirect } from "next/navigation";
import type { createClient } from "@/lib/supabase/server";
import { fullAccess, hasPermission, homeFor, type PlatformPermission } from "@/lib/platform-permissions";
import { twoFactorPagePath } from "./auth/two-factor.ts";
import { loadFailure } from "./load-failure.ts";

type PlatformClient = Awaited<ReturnType<typeof createClient>>;
type AccessCheck = (
  step: "session_check" | "admin_check",
  result: "started" | "passed" | "failed",
  error?: unknown,
  status?: number,
) => void;

export async function liveSessionStatus(client: PlatformClient, reportFailure?: (error: unknown, status: number) => void) {
  const { data, error, status } = await client.rpc("growdesk_session_status", { record_activity: false });
  if (error) reportFailure?.(error, status);
  if (error?.code === "PT401" || data?.status === "expired") return "expired";
  if (!error && data?.status === "mfa_required") return "mfa_required";
  return !error && data?.status === "active" ? "active" : "unavailable";
}

async function requireLiveSession(client: PlatformClient, observe?: AccessCheck) {
  observe?.("session_check", "started");
  const { data: auth, error } = await client.auth.getClaims();
  if (!auth?.claims?.sub) {
    observe?.("session_check", "failed", error, error?.status);
    redirect("/login");
  }
  let rpcFailure: { error: unknown; status: number } | undefined;
  const status = await liveSessionStatus(client, (error, status) => { rpcFailure = { error, status }; });
  if (status !== "active") observe?.("session_check", "failed", rpcFailure?.error, rpcFailure?.status);
  if (status === "expired") redirect("/login?message=session-expired");
  if (status === "mfa_required") redirect(twoFactorPagePath);
  if (status !== "active") throw loadFailure("session", "Chưa thể xác minh phiên làm việc.", rpcFailure?.error as { code?: unknown } | undefined, rpcFailure?.status);
  observe?.("session_check", "passed");
  return auth.claims.sub;
}

export async function requirePlatformAdminAccess(client: PlatformClient, observe?: AccessCheck) {
  // Both questions at once (one round trip less); the session decides first, as its redirect wins.
  const [userId, { data, error, status }] = await Promise.all([requireLiveSession(client, observe), client.rpc("is_platform_admin")]);
  observe?.("admin_check", "started");
  if (data !== true) {
    observe?.("admin_check", "failed", error, status);
    // Staff with a role land on their first page; others on /admin (access denied).
    const home = homeFor(await myPlatformPermissions(client));
    redirect(home && home !== "/admin" ? home : "/admin");
  }
  observe?.("admin_check", "passed");
  return userId;
}

/**
 * The caller's staff permissions: ["*"] for a full platform admin, the role's permissions for staff,
 * [] for anyone else. Before migration 202612040004 the RPC does not exist: fall back to the former
 * rules (full admin, or support tickets only).
 */
export function myPlatformPermissions(client: PlatformClient): Promise<string[]> {
  // A client lives for one request of one caller, so a page that asks twice shares the first answer.
  let request = permissionRequests.get(client);
  if (!request) permissionRequests.set(client, request = readPlatformPermissions(client));
  return request;
}
const permissionRequests = new WeakMap<PlatformClient, Promise<string[]>>();

async function readPlatformPermissions(client: PlatformClient): Promise<string[]> {
  const { data, error } = await client.rpc("my_platform_permissions");
  if (!error) return Array.isArray(data) ? (data as string[]) : [];
  if (error.code !== "PGRST202") return [];
  const admin = await client.rpc("is_platform_admin");
  if (admin.data === true) return [fullAccess];
  const support = await client.rpc("has_support_ticket_permission");
  return support.data === true && !support.error ? ["support.manage"] : [];
}

/**
 * Page and action guard for staff areas: live session, then the permission (full admins always
 * pass). Without it the caller is sent to the first page their role opens. Returns the user id;
 * pages that hide manage actions also read myPlatformPermissions().
 */
export async function requirePlatformPermission(client: PlatformClient, permission: PlatformPermission, observe?: AccessCheck) {
  // Both questions at once (one round trip less); the session decides first, as its redirect wins.
  const [userId, permissions] = await Promise.all([requireLiveSession(client, observe), myPlatformPermissions(client)]);
  observe?.("admin_check", "started");
  if (!hasPermission(permissions, permission)) {
    observe?.("admin_check", "failed");
    redirect(homeFor(permissions) ?? "/admin");
  }
  observe?.("admin_check", "passed");
  return userId;
}

export async function requireSupportTicketAccess(client: PlatformClient) {
  const userId = await requireLiveSession(client);
  const { data, error } = await client.rpc("has_support_ticket_permission");
  if (error?.code === "PGRST202") {
    const legacy = await client.rpc("is_platform_admin");
    if (!legacy.error && legacy.data === true) return userId;
  }
  if (error || data !== true) redirect("/admin");
  return userId;
}

export async function requireMerchantAccount(client: PlatformClient) {
  // Both checks at once: the session check still decides first (its redirect wins), the account
  // type is only read once the session is live.
  const [, { data, error, status }] = await Promise.all([requireLiveSession(client), client.rpc("platform_account_access")]);
  if (error) throw loadFailure("account_type", "Không xác minh được loại tài khoản.", error, status);
  if (data === "admin" || data === "admin_inactive") redirect("/admin");
  if (data === "merchant") return;
  throw new Error("Không xác minh được loại tài khoản.");
}
