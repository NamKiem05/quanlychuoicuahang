import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authCookieOptions, getSupabaseEnv, sessionCookieSettings } from "./env";
import { browserAgentHeaders } from "./browser-agent";

export async function createClient() {
  const { url, publishableKey } = getSupabaseEnv();
  const cookieStore = await cookies();
  const { preferenceCookie, optionsFor } = sessionCookieSettings(url);
  const agentHeaders = await browserAgentHeaders();

  return createServerClient(url, publishableKey, {
    global: { headers: agentHeaders },
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          const sessionOnly = cookieStore.get(preferenceCookie)?.value === "1";
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, optionsFor(name, options, sessionOnly)),
          );
        } catch {
          // Server Components can't write cookies. The proxy refreshes sessions.
        }
      },
    },
  });
}
