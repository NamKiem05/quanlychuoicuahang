import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { clientIp } from "@/lib/security/events";

type SessionClient = Awaited<ReturnType<typeof createClient>>;

export type AdminActivityTarget = {
  type: "store" | "account" | "plan" | "payment" | "review" | "invoice" | "content" | "setting" | "theme" | "domain" | "shipping" | "category" | "legal" | "backup" | "session" | "alert" | "monitoring" | "notification" | "staff" | "expense";
  id?: string | null;
  label?: string | null;
  storeId?: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Keeps the detail small and free of secrets: short strings, numbers, booleans and short lists only. */
function safeDetail(detail: Record<string, unknown> | undefined) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail ?? {}).slice(0, 20)) {
    if (/password|secret|token|key|ciphertext/i.test(key)) continue;
    if (value === null || value === undefined || value === "") continue;
    if (typeof value === "string") out[key] = value.slice(0, 300);
    else if (typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (Array.isArray(value)) out[key] = value.slice(0, 20).map((item) => String(item).slice(0, 80));
  }
  return out;
}

/**
 * Writes one row of the admin activity log (migration 202612140011) for the signed-in staff
 * account. Call it after the action succeeded, before redirect(). Never throws: the action has
 * already happened, so a failed write is only reported in the server log.
 */
export async function recordAdminActivity(
  supabase: SessionClient,
  action: string,
  target?: AdminActivityTarget,
  detail?: Record<string, unknown>,
) {
  try {
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (!claims?.sub) return;
    const source = await headers();
    const { error } = await createAdminClient().from("admin_activity_log").insert({
      actor_id: claims.sub,
      actor_email: typeof claims.email === "string" ? claims.email.toLowerCase().slice(0, 254) : null,
      action,
      target_type: target?.type ?? null,
      target_id: target?.id ? String(target.id).slice(0, 120) : null,
      target_label: target?.label ? target.label.slice(0, 200) : null,
      store_id: target?.storeId && UUID.test(target.storeId) ? target.storeId : null,
      detail: safeDetail(detail),
      ip: clientIp(source),
      user_agent: source.get("user-agent")?.slice(0, 400) ?? null,
    });
    if (error) console.error("admin_activity_log insert failed", action, error.code);
  } catch (error) {
    console.error("admin_activity_log insert failed", action, error instanceof Error ? error.message : "unknown");
  }
}
