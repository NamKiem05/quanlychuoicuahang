"use server";

import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { isEmailCode } from "@/lib/auth/otp";
import { clearRecoveryCookies, createRecoveryClient, startRecoveryContext } from "@/lib/supabase/recovery";

const cooldownCookie = "growdesk-recovery-cooldown";
const cooldownSeconds = 60;

export async function requestPasswordReset(address: string) {
  if (typeof address !== "string" || address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    return { status: "invalid-email" } as const;
  }

  try {
    const origin = (await headers()).get("origin");
    if (!origin) return { status: "unavailable" } as const;
    const redirectTo = new URL("/auth/callback", origin);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(redirectTo.hostname);
    if (redirectTo.origin !== origin || (redirectTo.protocol !== "https:" && !(local && redirectTo.protocol === "http:"))) {
      return { status: "unavailable" } as const;
    }
    redirectTo.searchParams.set("next", "reset-password");

    const store = await cookies();
    if (store.has(cooldownCookie)) return { status: "cooldown" } as const;
    store.set(cooldownCookie, "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: redirectTo.protocol === "https:",
      path: "/forgot-password",
      maxAge: cooldownSeconds,
    });

    const supabase = await createRecoveryClient();
    const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: redirectTo.href });
    // Account-specific responses, including recipient throttling or delivery failure, must look identical.
    const gatewayUnavailable = isAuthRetryableFetchError(error) && [0, 502, 503, 504].includes(error.status);
    return {
      status: gatewayUnavailable ? "unavailable" : "accepted",
    } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}

/**
 * Checks the emailed recovery code and opens the same recovery session as the emailed link
 * (/auth/callback?next=reset-password): session cookies of the recovery client plus the recovery
 * context bound to that session, which /reset-password requires before a password can be changed.
 * A wrong, expired or used code and an unknown email answer alike.
 */
export async function verifyPasswordResetCode(address: string, code: string) {
  if (typeof address !== "string" || address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || !isEmailCode(code)) {
    return { status: "invalid" } as const;
  }

  try {
    const supabase = await createRecoveryClient();
    const { data, error } = await supabase.auth.verifyOtp({ email: address, token: code, type: "recovery" });
    if (error) {
      if (error.status === 429 || error.code === "over_request_rate_limit") return { status: "rate-limited" } as const;
      if (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500) return { status: "unavailable" } as const;
      return { status: "invalid" } as const;
    }
    if (!data.session || !data.user) return { status: "invalid" } as const;

    const { data: verified, error: claimsError } = await supabase.auth.getClaims(data.session.access_token);
    const sessionId = verified?.claims.session_id;
    if (claimsError || typeof sessionId !== "string" || verified?.claims.sub !== data.user.id) {
      await clearRecoveryCookies();
      return { status: isAuthRetryableFetchError(claimsError) ? "unavailable" : "invalid" } as const;
    }
    await startRecoveryContext(data.user.id, sessionId);
    return { status: "verified" } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
