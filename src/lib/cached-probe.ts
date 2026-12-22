/**
 * One shared answer for a lookup that is the same for every visitor (the maintenance switch), refreshed at
 * most once per `ttlMs` per server instance. Concurrent callers share one in-flight load, so a burst of
 * requests costs one database query instead of one each. After a failed load the last good value is kept
 * and the next try waits only `failureTtlMs`, so an outage is noticed quickly without a query per request.
 * No imports: unit tested in tests/cached-probe.test.mjs.
 */
export type ProbeResult<T> = {
  /** Last value loaded successfully, or null before the first success. */
  value: T | null;
  /** Whether the latest load succeeded. */
  ok: boolean;
  /** When the latest load finished (ms since epoch, from `now`). */
  checkedAt: number;
  /** How long the latest load took. */
  latencyMs: number;
};

export function cachedProbe<T>(
  load: () => Promise<T>,
  { ttlMs, failureTtlMs, now = Date.now }: { ttlMs: number; failureTtlMs: number; now?: () => number },
) {
  let latest: ProbeResult<T> | null = null;
  let pending: Promise<ProbeResult<T>> | null = null;

  async function refresh(): Promise<ProbeResult<T>> {
    const started = now();
    try {
      const value = await load();
      latest = { value, ok: true, checkedAt: now(), latencyMs: now() - started };
    } catch {
      latest = { value: latest?.value ?? null, ok: false, checkedAt: now(), latencyMs: now() - started };
    }
    return latest;
  }

  return function read(): Promise<ProbeResult<T>> {
    if (latest && now() - latest.checkedAt < (latest.ok ? ttlMs : failureTtlMs)) return Promise.resolve(latest);
    pending ??= refresh().finally(() => { pending = null; });
    return pending;
  };
}
