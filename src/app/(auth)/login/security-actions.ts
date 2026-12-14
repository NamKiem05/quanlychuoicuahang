"use server";

import { createClient } from "@/lib/supabase/server";
import { recordSecurityEvent, signInLockSeconds, twoFactorLockSeconds } from "@/lib/security/events";

const failureReasons = new Set(["invalid_credentials", "email_not_confirmed", "rate_limited", "user_banned", "unavailable", "other"]);
const methods = new Set(["password", "email_code"]);

/**
 * Called by the sign-in page right after Supabase answers. A success is only logged for the session
 * the request really carries (user and session ids come from the verified token, never from the
 * browser). A failure carries the typed email and a reason from a fixed list, and returns the seconds
 * the visitor must now wait if this failure locked them out (0 otherwise).
 */
export async function reportSignIn(outcome: "success" | "failed", method: string, email?: string, reason?: string) {
  if (!methods.has(method)) return 0;
  if (outcome === "success") {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (!claims?.sub) return 0;
    await recordSecurityEvent({ event: "login_success", method, userId: claims.sub, email: claims.email ?? null, sessionId: typeof claims.session_id === "string" ? claims.session_id : null });
    return 0;
  }
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 0;
  await recordSecurityEvent({ event: "login_failed", method, email, reason: reason && failureReasons.has(reason) ? reason : "other" });
  return signInLockSeconds(email);
}

/**
 * Asked by the sign-in page before it calls Supabase: seconds the visitor must wait after too many
 * failed attempts from this address or for this email (0 = go ahead). A refusal is logged.
 */
export async function checkSignIn(method: string, email: string) {
  if (!methods.has(method) || typeof email !== "string" || email.length > 254) return 0;
  const seconds = await signInLockSeconds(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? email : null);
  if (seconds > 0) await recordSecurityEvent({ event: "login_blocked", method, email, reason: "too_many_failures" });
  return seconds;
}

/** The same before a two-factor code is checked, for the signed-in (password-only) account. */
export async function checkTwoFactor() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return 0;
  const seconds = await twoFactorLockSeconds(claims.sub);
  if (seconds > 0) await recordSecurityEvent({ event: "mfa_blocked", method: "totp", userId: claims.sub, email: claims.email ?? null, reason: "too_many_failures" });
  return seconds;
}

/** The two-factor step: logged against the signed-in (password-only) session; a failure returns the seconds to wait if it locked the account. */
export async function reportTwoFactor(outcome: "success" | "failed") {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return 0;
  const verified = claims.aal === "aal2";
  // A "success" the token does not confirm is logged as what it is.
  const event = outcome === "success" && verified ? "mfa_success" : "mfa_failed";
  await recordSecurityEvent({ event, method: "totp", userId: claims.sub, email: claims.email ?? null, sessionId: typeof claims.session_id === "string" ? claims.session_id : null, reason: outcome === "failed" ? "wrong_code" : verified ? null : "not_verified" });
  return event === "mfa_failed" ? twoFactorLockSeconds(claims.sub) : 0;
}

/** Logged before the session is ended, so it still names the account. */
export async function reportSignOut() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return;
  await recordSecurityEvent({ event: "logout", userId: claims.sub, email: claims.email ?? null, sessionId: typeof claims.session_id === "string" ? claims.session_id : null });
}
