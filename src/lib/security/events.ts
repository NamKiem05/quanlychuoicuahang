import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

export type SecurityEvent = "login_success" | "login_failed" | "mfa_success" | "mfa_failed" | "logout";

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
    if ((entry.event === "login_failed" || entry.event === "mfa_failed") && ip) {
      const since = new Date(Date.now() - 60_000).toISOString();
      const { count } = await admin.from("security_events").select("id", { count: "exact", head: true })
        .eq("ip", ip).in("event", ["login_failed", "mfa_failed"]).gte("occurred_at", since);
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
