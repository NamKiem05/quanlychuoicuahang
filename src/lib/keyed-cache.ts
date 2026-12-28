/**
 * Short in-memory cache for data that is the same for every visitor, one entry per key (a store's public
 * data by slug). Concurrent readers of a key share one load, so a burst of page views costs one set of
 * queries. When a refresh fails, the last good value is served for up to `staleMs` more; with none, the
 * error reaches the caller. After a failure the next try waits `failureTtlMs`, so a struggling database
 * is not asked again by every visitor. Entries are shared between requests: callers must not change them.
 * No imports: unit tested in tests/keyed-cache.test.mjs.
 */
type Entry<T> = {
  loaded: { value: T; at: number } | null;
  failed: { error: unknown; at: number } | null;
  pending: Promise<T> | null;
};

export type KeyedCacheOptions = { ttlMs: number; failureTtlMs: number; staleMs: number; maxEntries: number; now?: () => number };

export function createKeyedCache<T>({ ttlMs, failureTtlMs, staleMs, maxEntries, now = Date.now }: KeyedCacheOptions) {
  const entries = new Map<string, Entry<T>>();

  function afterFailure(entry: Entry<T>, error: unknown): T {
    if (entry.loaded && now() - entry.loaded.at < ttlMs + staleMs) return entry.loaded.value;
    throw error;
  }

  async function refresh(entry: Entry<T>, load: () => Promise<T>): Promise<T> {
    try {
      const value = await load();
      entry.loaded = { value, at: now() };
      entry.failed = null;
      return value;
    } catch (error) {
      entry.failed = { error, at: now() };
      return afterFailure(entry, error);
    } finally {
      entry.pending = null;
    }
  }

  return {
    async read(key: string, load: () => Promise<T>): Promise<T> {
      const entry: Entry<T> = entries.get(key) ?? { loaded: null, failed: null, pending: null };
      // Most recently used last; the oldest leaves first, so made-up keys cannot fill the memory.
      entries.delete(key);
      entries.set(key, entry);
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);

      if (entry.pending) return entry.pending;
      if (entry.failed && now() - entry.failed.at < failureTtlMs) return afterFailure(entry, entry.failed.error);
      if (!entry.failed && entry.loaded && now() - entry.loaded.at < ttlMs) return entry.loaded.value;
      entry.pending = refresh(entry, load);
      return entry.pending;
    },
    /**
     * Drops the entries that match. An entry still on its first load has no value to test, so it is
     * dropped too: it may have read the data from before the change. Its own readers still get an answer.
     */
    forget(matches: (key: string, value: T) => boolean) {
      for (const [key, entry] of entries) {
        if (!entry.loaded || matches(key, entry.loaded.value)) entries.delete(key);
      }
    },
  };
}
