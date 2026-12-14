import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

export type SecurityEvent = "login_success" | "login_failed" | "mfa_success" | "mfa_failed" | "logout" | "login_blocked" | "mfa_blocked";
const cappedEvents = ["login_failed", "mfa_failed", "login_blocked", "mfa_blocked"];

/** The visitor's address as Vercel saw it; a value the client sent itself is never trusted alone. */
export function clientIp(source: Headers) {
  const candidates = [
    source.get("x-vercel-forwarded-for"),
    source.get("x-real-ip"),
    source.get("x-forwarded-for")?.split(",")[0],
  ];
  for (const value of candidates) {
    const ip = value?.trim() ?? "";
    if (ip && isIP(ip)) return ip;
  }
  return null;
}

/**
 * Writes one row of the sign-in log. Never throws: a sign-in must not fail because the log could
 * not be written. Failed attempts reported by browsers are capped per address (30 a minute) so a
 * script cannot flood the log.
 */
export async function recordSecurityEvent(entry: {
  event: SecurityEvent;
  userId?: string | null;
  email?: string | null;
  method?: string | null;
  reason?: string | null;
  sessionId?: string | null;
}) {
  try {
    const source = await headers();
    const ip = clientIp(source);
    const admin = createAdminClient();
    if (cappedEvents.includes(entry.event) && ip) {
      const since = new Date(Date.now() - 60_000).toISOString();
      const { count } = await admin.from("security_events").select("id", { count: "exact", head: true })
        .eq("ip", ip).in("event", cappedEvents).gte("occurred_at", since);
      if ((count ?? 0) >= 30) return;
    }
    await admin.from("security_events").insert({
      event: entry.event,
      user_id: entry.userId ?? null,
      email: entry.email ? entry.email.trim().toLowerCase().slice(0, 254) : null,
      method: entry.method?.slice(0, 40) ?? null,
      reason: entry.reason?.slice(0, 80) ?? null,
      session_id: entry.sessionId && /^[0-9a-f-]{36}$/i.test(entry.sessionId) ? entry.sessionId : null,
      ip,
      user_agent: source.get("user-agent")?.slice(0, 400) ?? null,
    });
  } catch {
    // Logging is best effort.
  }
}

/**
 * Temporary lock after repeated failures (202612140007): minutes left before this address or email
 * may try again, or 0. Fails open: if the check cannot run, sign-in goes ahead as before.
 */
export async function signInLockMinutes(email: string | null) {
  try {
    const ip = clientIp(await headers());
    if (!ip && !email) return 0;
    const { data, error } = await createAdminClient().rpc("security_login_lock", { p_ip: ip, p_email: email?.trim().toLowerCase() ?? null });
    const until = !error && Array.isArray(data) && data[0]?.locked_until ? Date.parse(data[0].locked_until) : NaN;
    return Number.isFinite(until) && until > Date.now() ? Math.ceil((until - Date.now()) / 60_000) : 0;
  } catch {
    return 0;
  }
}

/** The same for wrong two-factor codes on one account. */
export async function twoFactorLockMinutes(userId: string) {
  try {
    const { data, error } = await createAdminClient().rpc("security_mfa_lock", { p_user: userId });
    const until = !error && typeof data === "string" ? Date.parse(data) : NaN;
    return Number.isFinite(until) && until > Date.now() ? Math.ceil((until - Date.now()) / 60_000) : 0;
  } catch {
    return 0;
  }
}
