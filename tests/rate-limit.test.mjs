import assert from "node:assert/strict";
import { test } from "node:test";
import { createRateLimiter, hashSubject } from "../src/lib/security/rate-limit.ts";
import { classifyRequest, rateLimitPolicies, signedInWriteRule } from "../src/lib/security/rate-limit-config.ts";
import { trustedClientIp } from "../src/lib/security/client-ip.ts";

function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms) => { time += ms; } };
}

/** A fake Upstash REST endpoint that runs the limiter's Lua script semantics on a Map. */
function fakeRedis(time, { failing = () => false } = {}) {
  const store = new Map();
  const calls = { count: 0 };
  const read = (key) => {
    const entry = store.get(key);
    if (entry && entry.expiresAt !== null && entry.expiresAt <= time.now()) { store.delete(key); return null; }
    return entry ?? null;
  };
  const fetchImpl = async (_url, init) => {
    calls.count += 1;
    assert.equal(init.headers.Authorization, "Bearer secret-token");
    if (failing()) throw new Error("connect ECONNREFUSED");
    const [command, , numKeys, ...rest] = JSON.parse(init.body);
    assert.equal(command, "EVAL");
    const keys = rest.slice(0, Number(numKeys));
    const args = rest.slice(Number(numKeys)).map(Number);
    const counters = keys.length - 1;
    const out = [];
    let blocked = false;
    for (let i = 0; i < counters; i += 1) {
      const [limit, window] = [args[i * 2], args[i * 2 + 1]];
      const entry = read(keys[i]) ?? { value: 0, expiresAt: null };
      entry.value += 1;
      if (entry.value === 1 || entry.expiresAt === null) entry.expiresAt = time.now() + window;
      store.set(keys[i], entry);
      if (entry.value > limit) blocked = true;
      out.push(entry.value, entry.expiresAt - time.now());
    }
    if (blocked) {
      const stats = read(keys[counters]) ?? { value: 0, expiresAt: null };
      stats.value += 1;
      stats.expiresAt = time.now() + args[counters * 2];
      store.set(keys[counters], stats);
    }
    return new Response(JSON.stringify({ result: out }), { status: 200 });
  };
  return { fetchImpl, store, calls, value: (key) => read(key)?.value ?? 0 };
}

const limiterWith = (redis, time, extra = {}) =>
  createRateLimiter({ url: "https://redis.example", token: "secret-token", fetchImpl: redis.fetchImpl, now: time.now, ...extra });

const check = (id, key, limit, windowMs = 60_000) => ({ id, key, limit, windowMs });

test("IP over its limit gets 429 with Retry-After until the window resets", async () => {
  const time = clock();
  const redis = fakeRedis(time);
  const limiter = limiterWith(redis, time);
  const ip = [check("page-ip", "rl:ip:a", 3)];
  for (let i = 0; i < 3; i += 1) assert.equal((await limiter.check(ip, { whenUnavailable: "allow", statsKey: "s" })).allowed, true);
  time.advance(20_000);
  const blocked = await limiter.check(ip, { whenUnavailable: "allow", statsKey: "s" });
  assert.deepEqual({ allowed: blocked.allowed, by: blocked.blockedBy, retry: blocked.retryAfterSeconds, source: blocked.source },
    { allowed: false, by: "page-ip", retry: 40, source: "redis" });
  assert.equal(redis.value("s"), 1, "blocked requests are counted for monitoring");
  time.advance(40_000);
  assert.equal((await limiter.check(ip, { whenUnavailable: "allow", statsKey: "s" })).allowed, true, "new window");
});

test("another IP, user or store has its own counter", async () => {
  const time = clock();
  const limiter = limiterWith(fakeRedis(time), time);
  const options = { whenUnavailable: "allow", statsKey: "s" };
  assert.equal((await limiter.check([check("u", "rl:user:1", 1)], options)).allowed, true);
  assert.equal((await limiter.check([check("u", "rl:user:1", 1)], options)).allowed, false, "user over limit");
  assert.equal((await limiter.check([check("u", "rl:user:2", 1)], options)).allowed, true, "other user unaffected");
  assert.equal((await limiter.check([check("st", "rl:store:a", 2)], options)).allowed, true);
  assert.equal((await limiter.check([check("st", "rl:store:a", 2)], options)).allowed, true);
  assert.equal((await limiter.check([check("st", "rl:store:a", 2)], options)).allowed, false, "store over limit");
  assert.equal((await limiter.check([check("st", "rl:store:b", 2)], options)).allowed, true, "other store unaffected");
});

test("several rules in one round trip: the tightest exceeded one decides", async () => {
  const time = clock();
  const redis = fakeRedis(time);
  const limiter = limiterWith(redis, time);
  const rules = [check("auth-ip", "k:min", 2, 60_000), check("auth-ip-hour", "k:hour", 100, 3_600_000)];
  for (let i = 0; i < 2; i += 1) await limiter.check(rules, { whenUnavailable: "local", statsKey: "s" });
  const blocked = await limiter.check(rules, { whenUnavailable: "local", statsKey: "s" });
  assert.equal(blocked.blockedBy, "auth-ip");
  assert.equal(redis.calls.count, 3, "one Redis call per request");
});

test("Redis unavailable: pages stay open, sensitive groups count in memory, Redis is skipped for a while", async () => {
  const time = clock();
  let down = true;
  const redis = fakeRedis(time, { failing: () => down });
  const limiter = limiterWith(redis, time, { breakerMs: 10_000 });
  const page = await limiter.check([check("page-ip", "p", 1)], { whenUnavailable: "allow", statsKey: "s" });
  assert.deepEqual({ allowed: page.allowed, source: page.source }, { allowed: true, source: "off" });
  for (let i = 0; i < 2; i += 1) await limiter.check([check("page-ip", "p", 1)], { whenUnavailable: "allow", statsKey: "s" });
  assert.equal(redis.calls.count, 1, "no Redis call per request while it is down");
  const first = await limiter.check([check("auth-ip", "a", 1)], { whenUnavailable: "local", statsKey: "s" });
  const second = await limiter.check([check("auth-ip", "a", 1)], { whenUnavailable: "local", statsKey: "s" });
  assert.deepEqual([first.allowed, first.source, second.allowed, second.source], [true, "local", false, "local"]);
  down = false;
  time.advance(10_000);
  const back = await limiter.check([check("page-ip", "p2", 5)], { whenUnavailable: "allow", statsKey: "s" });
  assert.equal(back.source, "redis", "Redis is tried again after the pause");
});

test("a slow or broken Redis answer counts as unavailable", async () => {
  const time = clock();
  const limiter = createRateLimiter({
    url: "https://redis.example", token: "t", now: time.now,
    fetchImpl: async () => new Response(JSON.stringify({ error: "ERR" }), { status: 400 }),
  });
  const decision = await limiter.check([check("x", "k", 1)], { whenUnavailable: "allow", statsKey: "s" });
  assert.deepEqual({ allowed: decision.allowed, source: decision.source }, { allowed: true, source: "off" });
});

test("without Redis configured the limiter is off and never blocks", async () => {
  const limiter = createRateLimiter({});
  assert.equal(limiter.configured, false);
  for (let i = 0; i < 5; i += 1) {
    const decision = await limiter.check([check("x", "k", 1)], { whenUnavailable: "local", statsKey: "s" });
    assert.equal(decision.allowed, true);
  }
});

test("the client IP only comes from Vercel's own header; forged proxy headers are ignored", () => {
  const headers = (values) => new Headers(values);
  assert.equal(trustedClientIp(headers({ "x-vercel-forwarded-for": "203.0.113.7" }), { VERCEL: "1" }), "203.0.113.7");
  assert.equal(trustedClientIp(headers({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "1.2.3.4" }), { VERCEL: "1" }), null);
  assert.equal(trustedClientIp(headers({ "x-vercel-forwarded-for": "not-an-ip" }), { VERCEL: "1" }), null);
  assert.equal(trustedClientIp(headers({ "x-vercel-forwarded-for": "203.0.113.7" }), {}), null, "off Vercel nothing is trusted");
});

test("subjects are hashed with the secret, never stored raw", async () => {
  const a = await hashSubject("203.0.113.7", "s1");
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.ok(!a.includes("203"));
  assert.notEqual(a, await hashSubject("203.0.113.7", "s2"));
  assert.equal(a, await hashSubject("203.0.113.7", "s1"));
});

test("requests are classified into the right group", () => {
  assert.equal(classifyRequest("/", "GET"), "page");
  assert.equal(classifyRequest("/pages/lien-he", "GET"), "page");
  assert.equal(classifyRequest("/api/store-orders", "POST"), "api");
  assert.equal(classifyRequest("/api/webhooks/sepay", "POST"), "webhook");
  assert.equal(classifyRequest("/login", "POST"), "auth");
  assert.equal(classifyRequest("/login/xac-minh", "POST"), "auth");
  assert.equal(classifyRequest("/forgot-password", "POST"), "auth");
  assert.equal(classifyRequest("/login", "GET"), "page");
  assert.equal(classifyRequest("/dashboard/menu", "POST"), "write");
  assert.equal(classifyRequest("/loginx", "POST"), "write", "prefix match is per path segment");
});

test("policies: sensitive groups keep limiting without Redis; pages and webhooks never fail closed", () => {
  assert.equal(rateLimitPolicies.auth.whenUnavailable, "local");
  assert.equal(rateLimitPolicies.write.whenUnavailable, "local");
  assert.equal(rateLimitPolicies.page.whenUnavailable, "allow");
  assert.equal(rateLimitPolicies.webhook.whenUnavailable, "allow");
  assert.equal(signedInWriteRule.by, "user");
  for (const policy of Object.values(rateLimitPolicies)) {
    for (const rule of policy.rules) assert.ok(rule.limit > 0 && rule.windowSeconds > 0 && ["ip", "store"].includes(rule.by), rule.id);
  }
});
