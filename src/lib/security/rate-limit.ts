/**
 * Shared rate limiter on Upstash Redis (REST API, no client library). All counters of one request are
 * counted by one Lua script, so a request costs one round trip and the counting is atomic across every
 * server instance: fixed windows, INCR with the expiry set on the first hit.
 *
 * If Redis is not configured the limiter is off (every check allows). If Redis fails or is slow, the next
 * `breakerMs` skip it, and each policy says what to do meanwhile: allow, or count in this instance's memory.
 * No imports: unit tested in tests/rate-limit.test.mjs with a fake Redis.
 */

export type LimitCheck = { id: string; key: string; limit: number; windowMs: number };

export type LimitDecision = {
  allowed: boolean;
  /** Seconds until the tightest exceeded window resets (0 when allowed). */
  retryAfterSeconds: number;
  /** The rule that blocked, for logs and the 429 response. */
  blockedBy: string | null;
  /** "redis" normally; "local" when counted in memory because Redis failed; "off" when not counted at all. */
  source: "redis" | "local" | "off";
};

type Options = {
  url?: string;
  token?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Per Redis call; a slow Redis must not slow every page. */
  timeoutMs?: number;
  /** After a Redis failure, how long to stop trying it. */
  breakerMs?: number;
  /** Most counters kept in memory while Redis is down; the oldest go first. */
  localCapacity?: number;
};

/** KEYS: the counters, then the blocked-requests statistic. ARGV: limit and window (ms) per counter, then the statistic's lifetime. */
const SCRIPT = `
local n = #KEYS - 1
local out = {}
local blocked = false
for i = 1, n do
  local limit = tonumber(ARGV[i * 2 - 1])
  local window = tonumber(ARGV[i * 2])
  local count = redis.call('INCR', KEYS[i])
  local ttl = redis.call('PTTL', KEYS[i])
  if count == 1 or ttl < 0 then
    redis.call('PEXPIRE', KEYS[i], window)
    ttl = window
  end
  if count > limit then blocked = true end
  out[#out + 1] = count
  out[#out + 1] = ttl
end
if blocked then
  redis.call('INCR', KEYS[n + 1])
  redis.call('PEXPIRE', KEYS[n + 1], tonumber(ARGV[n * 2 + 1]))
end
return out
`;

/** Blocked requests per group per minute, kept two days for the monitoring pages. */
const STATS_TTL_MS = 2 * 24 * 3600 * 1000;

function decide(checks: LimitCheck[], counts: { count: number; ttlMs: number }[], source: "redis" | "local"): LimitDecision {
  let retryMs = 0;
  let blockedBy: string | null = null;
  checks.forEach((check, index) => {
    const { count, ttlMs } = counts[index];
    if (count > check.limit && ttlMs >= retryMs) {
      retryMs = ttlMs;
      blockedBy = check.id;
    }
  });
  return { allowed: blockedBy === null, retryAfterSeconds: blockedBy ? Math.max(1, Math.ceil(retryMs / 1000)) : 0, blockedBy, source };
}

export function createRateLimiter({
  url, token, fetchImpl = fetch, now = Date.now, timeoutMs = 400, breakerMs = 10_000, localCapacity = 10_000,
}: Options = {}) {
  const configured = Boolean(url && token);
  let redisDownUntil = 0;
  const local = new Map<string, { count: number; resetAt: number }>();

  async function countInRedis(checks: LimitCheck[], statsKey: string) {
    const body = ["EVAL", SCRIPT, String(checks.length + 1), ...checks.map((check) => check.key), statsKey,
      ...checks.flatMap((check) => [String(check.limit), String(check.windowMs)]), String(STATS_TTL_MS)];
    const response = await fetchImpl(url as string, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const payload = (await response.json().catch(() => null)) as { result?: unknown } | null;
    const result = payload?.result;
    if (!response.ok || !Array.isArray(result) || result.length !== checks.length * 2) throw new Error("rate_limit_redis_failed");
    return checks.map((_, index) => ({ count: Number(result[index * 2]), ttlMs: Number(result[index * 2 + 1]) }));
  }

  function countLocally(checks: LimitCheck[]) {
    const time = now();
    return checks.map((check) => {
      let entry = local.get(check.key);
      if (!entry || entry.resetAt <= time) {
        entry = { count: 0, resetAt: time + check.windowMs };
        local.delete(check.key);
        if (local.size >= localCapacity) local.delete(local.keys().next().value as string);
        local.set(check.key, entry);
      }
      entry.count += 1;
      return { count: entry.count, ttlMs: entry.resetAt - time };
    });
  }

  return {
    configured,
    /** `statsKey` counts this request if it is blocked (per group per minute, for monitoring). */
    async check(checks: LimitCheck[], options: { whenUnavailable: "allow" | "local"; statsKey: string }): Promise<LimitDecision> {
      if (!configured || checks.length === 0) return { allowed: true, retryAfterSeconds: 0, blockedBy: null, source: "off" };
      if (now() >= redisDownUntil) {
        try {
          return decide(checks, await countInRedis(checks, options.statsKey), "redis");
        } catch {
          redisDownUntil = now() + breakerMs;
        }
      }
      if (options.whenUnavailable === "allow") return { allowed: true, retryAfterSeconds: 0, blockedBy: null, source: "off" };
      return decide(checks, countLocally(checks), "local");
    },
  };
}

/** A counter key that does not store the raw value (IP, user id): SHA-256 with a server secret. */
export async function hashSubject(value: string, secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${secret}:${value}`));
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
