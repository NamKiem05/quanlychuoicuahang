import { createBrowserClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { authCookieOptions, getSupabaseEnv, sessionCookieSettings } from "./env";

export async function isSocialLoginEnabled(provider: "google" | "facebook") {
  const { url, publishableKey } = getSupabaseEnv();
  const response = await fetch(new URL("/auth/v1/settings", url), {
    headers: { apikey: publishableKey },
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error("Could not read Supabase Auth settings");
  const settings = await response.json();
  return settings?.external?.[provider] !== false;
}

export function setRememberLogin(remember: boolean) {
  const { preferenceCookie } = sessionCookieSettings(getSupabaseEnv().url);
  document.cookie = serializeCookieHeader(preferenceCookie, remember ? "" : "1", {
    ...authCookieOptions,
    path: "/",
    sameSite: "lax",
    maxAge: remember ? 0 : undefined,
  });
}

export function createClient() {
  const { url, publishableKey } = getSupabaseEnv();
  const { preferenceCookie, optionsFor } = sessionCookieSettings(url);
  return createBrowserClient(url, publishableKey, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => typeof document === "undefined" ? [] : parseCookieHeader(document.cookie),
      setAll(cookiesToSet) {
        const sessionOnly = parseCookieHeader(document.cookie).some(({ name, value }) => name === preferenceCookie && value === "1");
        for (const { name, value, options } of cookiesToSet) {
          document.cookie = serializeCookieHeader(name, value, optionsFor(name, options, sessionOnly));
        }
      },
    },
    auth: { detectSessionInUrl: false },
    global: {
      fetch(input, init) {
        const endpoint = new URL(input instanceof Request ? input.url : input.toString(), url);
        if (endpoint.pathname.endsWith("/auth/v1/token") && endpoint.searchParams.get("grant_type") === "password") {
          const timeout = AbortSignal.timeout(20_000);
          const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
          return fetch(input, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        }
        return fetch(input, init);
      },
    },
  });
}
