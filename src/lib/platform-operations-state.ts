import { createClient } from "@supabase/supabase-js";
import { cachedProbe } from "@/lib/cached-probe";
import { getSupabaseEnv, hasSupabaseEnv } from "@/lib/supabase/env";

export type PlatformOperations = { maintenance_enabled: boolean; maintenance_message: string };

/** How long a server instance reuses the maintenance switch: turning maintenance on or off takes effect within this. */
export const OPERATIONS_CACHE_SECONDS = 30;

let client: ReturnType<typeof createClient> | null = null;

/** Anonymous and cookie-free: the settings row is public (RLS lets anon read it) and the same for everyone. */
export function anonymousClient() {
  const { url, publishableKey } = getSupabaseEnv();
  client ??= createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

async function loadOperations(): Promise<PlatformOperations | null> {
  const { data, error } = await anonymousClient()
    .from("platform_operations_settings")
    .select("maintenance_enabled, maintenance_message")
    .eq("id", true)
    .abortSignal(AbortSignal.timeout(2500))
    .maybeSingle();
  if (error) throw error;
  return (data as PlatformOperations | null) ?? null;
}

/**
 * The maintenance switch, read from the database at most every 30 seconds per server instance (5 seconds
 * after a failed read). Every request goes through the proxy, so without this a flood of requests became
 * the same flood of database queries. Also tells /api/health whether the database answers.
 */
export const readPlatformOperations = hasSupabaseEnv()
  ? cachedProbe(loadOperations, { ttlMs: OPERATIONS_CACHE_SECONDS * 1000, failureTtlMs: 5000 })
  : async () => ({ value: null, ok: false, checkedAt: Date.now(), latencyMs: 0 });
