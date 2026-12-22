import { createServerClient } from "@supabase/ssr";
import type { NextRequest } from "next/server";
import { getPlatformDomain, getRequestHostname, resolveStoreSlug, storeSubdomainSlug } from "@/lib/supabase/proxy";
import { getSupabaseEnv, hasSupabaseEnv } from "@/lib/supabase/env";

export type SiteHost =
  | { kind: "platform"; origin: string }
  | { kind: "store"; origin: string; slug: string }
  /** <slug>.growdesk.vn with no active store behind it. */
  | { kind: "missing-store" }
  /** localhost, preview deployments, unknown domains. */
  | { kind: "other" };

/** Anonymous, cookie-free: these files are public and the same for every visitor of one host. */
export function anonymousServerClient() {
  const { url, publishableKey } = getSupabaseEnv();
  return createServerClient(url, publishableKey, { cookies: { getAll: () => [], setAll: () => {} } });
}

/**
 * Which site a request is for, by the same rules the proxy uses to serve storefronts. The Host header is
 * never echoed back: a URL is only built from the configured platform domain, or from a hostname the
 * database confirms belongs to an active store (its subdomain or a verified custom domain).
 */
export async function resolveSiteHost(request: NextRequest): Promise<SiteHost> {
  const platform = getPlatformDomain();
  const hostname = getRequestHostname(request);
  if (!platform || !hostname) return { kind: "other" };
  // www is not a store; it serves the platform, whose canonical address is the bare domain.
  if (hostname === platform || hostname === `www.${platform}`) return { kind: "platform", origin: `https://${platform}` };
  if (!hasSupabaseEnv()) return { kind: "other" };
  const slug = await resolveStoreSlug(request, anonymousServerClient());
  if (slug) return { kind: "store", origin: `https://${hostname}`, slug };
  return storeSubdomainSlug(hostname) ? { kind: "missing-store" } : { kind: "other" };
}
