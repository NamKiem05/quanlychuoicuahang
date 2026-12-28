import { after } from "next/server";
import { createKeyedCache } from "@/lib/keyed-cache";
import type { StorefrontData } from "@/lib/storefront-data";

/** How long a server instance reuses a store's public data, and the longest an edit can stay unseen on another instance. */
const TTL_MS = 30_000;
/** While the database fails, the last good copy is shown for up to this much longer. */
const STALE_MS = 10 * 60_000;

function newCaches() {
  return {
    pages: createKeyedCache<StorefrontData>({ ttlMs: TTL_MS, failureTtlMs: 3000, staleMs: STALE_MS, maxEntries: 200 }),
    // Which subdomains belong to an active store (the proxy asks on every page view).
    slugs: createKeyedCache<string | null>({ ttlMs: TTL_MS, failureTtlMs: 3000, staleMs: STALE_MS, maxEntries: 1000 }),
  };
}

/** On globalThis: pages, server actions and the proxy are separate bundles that must share one copy. */
const shared = globalThis as typeof globalThis & { __growdeskStorefront?: ReturnType<typeof newCaches> };
const caches = () => (shared.__growdeskStorefront ??= newCaches());

export const storefrontCache = () => caches().pages;
export const storeSlugCache = () => caches().slugs;

/**
 * Call in every server action that changes what a store page shows, as soon as the store is known (the
 * store of the session, never one sent by the browser). Runs when the action has ended, whichever way it
 * ends, so guests get the new data on their next page view. Only this server instance is cleared: others
 * follow within 30 seconds.
 */
export function refreshStorefront(storeId: string) {
  after(() => {
    caches().pages.forget((_slug, data) => !data || data.store.id === storeId);
    caches().slugs.forget(() => true);
  });
}

/** For platform changes that can touch any store (plans, themes, reviews). */
export function refreshAllStorefronts() {
  after(() => {
    caches().pages.forget(() => true);
    caches().slugs.forget(() => true);
  });
}
