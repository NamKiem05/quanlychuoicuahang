import { redirect } from "next/navigation";
import type { createClient } from "@/lib/supabase/server";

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
  const status = await liveSessionStatus(client, observe ? (error, status) => { rpcFailure = { error, status }; } : undefined);
  if (status !== "active") observe?.("session_check", "failed", rpcFailure?.error, rpcFailure?.status);
  if (status === "expired") redirect("/login?message=session-expired");
  if (status !== "active") throw new Error("Chưa thể xác minh phiên làm việc.");
  observe?.("session_check", "passed");
  return auth.claims.sub;
}

export async function requirePlatformAdminAccess(client: PlatformClient, observe?: AccessCheck) {
  const userId = await requireLiveSession(client, observe);
  observe?.("admin_check", "started");
  const { data, error, status } = await client.rpc("is_platform_admin");
  if (data !== true) {
    observe?.("admin_check", "failed", error, status);
    const support = await client.rpc("has_support_ticket_permission");
    redirect(support.data === true && !support.error ? "/admin/tickets" : "/admin");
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
  await requireLiveSession(client);
  const { data, error } = await client.rpc("platform_account_access");
  if (error) throw new Error("Không xác minh được loại tài khoản.");
  if (data === "admin" || data === "admin_inactive") redirect("/admin");
  if (data === "merchant") return;
  throw new Error("Không xác minh được loại tài khoản.");
}
