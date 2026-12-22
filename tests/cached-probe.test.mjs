import assert from "node:assert/strict";
import { test } from "node:test";
import { cachedProbe } from "../src/lib/cached-probe.ts";

function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms) => { time += ms; } };
}

test("a burst of reads costs one load; the answer is reused until the TTL passes", async () => {
  const time = clock();
  let loads = 0;
  const read = cachedProbe(async () => { loads += 1; return { maintenance_enabled: false }; }, { ttlMs: 30_000, failureTtlMs: 5_000, now: time.now });
  const results = await Promise.all(Array.from({ length: 1000 }, () => read()));
  assert.equal(loads, 1, "1000 concurrent requests share one in-flight load");
  assert.ok(results.every((result) => result.ok && result.value.maintenance_enabled === false));
  time.advance(29_999);
  await read();
  assert.equal(loads, 1, "still fresh just before the TTL");
  time.advance(1);
  await read();
  assert.equal(loads, 2, "reloaded once the TTL has passed");
});

test("a failed load keeps the last good value, reports not ok and retries after the shorter delay", async () => {
  const time = clock();
  let fail = false;
  let loads = 0;
  const read = cachedProbe(async () => {
    loads += 1;
    if (fail) throw new Error("connection timeout");
    return { maintenance_enabled: true };
  }, { ttlMs: 30_000, failureTtlMs: 5_000, now: time.now });
  assert.equal((await read()).value.maintenance_enabled, true);
  fail = true;
  time.advance(30_000);
  const failed = await read();
  assert.equal(failed.ok, false);
  assert.equal(failed.value.maintenance_enabled, true, "the switch does not flip because the database is unreachable");
  time.advance(4_999);
  await read();
  assert.equal(loads, 2, "no query per request during an outage");
  fail = false;
  time.advance(1);
  const recovered = await read();
  assert.equal(recovered.ok, true);
  assert.equal(loads, 3);
});

test("before any success the value is null (the proxy then keeps the site open)", async () => {
  const read = cachedProbe(async () => { throw new Error("down"); }, { ttlMs: 30_000, failureTtlMs: 5_000, now: clock().now });
  const result = await read();
  assert.equal(result.ok, false);
  assert.equal(result.value, null);
});

test("latency of the load is recorded", async () => {
  const time = clock();
  const read = cachedProbe(async () => { time.advance(1_234); return 1; }, { ttlMs: 30_000, failureTtlMs: 5_000, now: time.now });
  assert.equal((await read()).latencyMs, 1_234);
});
