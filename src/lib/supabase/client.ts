import { createBrowserClient } from "@supabase/ssr";
import { authCookieOptions, getSupabaseEnv } from "./env";

export function createClient() {
  const { url, publishableKey } = getSupabaseEnv();
  return createBrowserClient(url, publishableKey, {
    cookieOptions: authCookieOptions,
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
