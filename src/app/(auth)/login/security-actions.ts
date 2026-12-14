"use server";

import { createClient } from "@/lib/supabase/server";
import { recordSecurityEvent } from "@/lib/security/events";

const failureReasons = new Set(["invalid_credentials", "email_not_confirmed", "rate_limited", "user_banned", "unavailable", "other"]);
const methods = new Set(["password", "email_code"]);

/**
 * Called by the sign-in page right after Supabase answers. A success is only logged for the session
 * the request really carries (user and session ids come from the verified token, never from the
 * browser). A failure carries the typed email and a reason from a fixed list.
 */
export async function reportSignIn(outcome: "success" | "failed", method: string, email?: string, reason?: string) {
  if (!methods.has(method)) return;
  if (outcome === "success") {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (!claims?.sub) return;
    await recordSecurityEvent({ event: "login_success", method, userId: claims.sub, email: claims.email ?? null, sessionId: typeof claims.session_id === "string" ? claims.session_id : null });
    return;
  }
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
  await recordSecurityEvent({ event: "login_failed", method, email, reason: reason && failureReasons.has(reason) ? reason : "other" });
}

/** The two-factor step: logged against the signed-in (password-only) session. */
export async function reportTwoFactor(outcome: "success" | "failed") {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return;
  const verified = claims.aal === "aal2";
  // A "success" the token does not confirm is logged as what it is.
  const event = outcome === "success" && verified ? "mfa_success" : "mfa_failed";
  await recordSecurityEvent({ event, method: "totp", userId: claims.sub, email: claims.email ?? null, sessionId: typeof claims.session_id === "string" ? claims.session_id : null, reason: outcome === "failed" ? "wrong_code" : verified ? null : "not_verified" });
}

/** Logged before the session is ended, so it still names the account. */
export async function reportSignOut() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return;
  await recordSecurityEvent({ event: "logout", userId: claims.sub, email: claims.email ?? null, sessionId: typeof claims.session_id === "string" ? claims.session_id : null });
}
