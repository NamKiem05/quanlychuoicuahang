import assert from "node:assert/strict";
import { test } from "node:test";
import { createKeyedCache } from "../src/lib/keyed-cache.ts";

function setup(options = {}) {
  let time = 1_000_000;
  const cache = createKeyedCache({ ttlMs: 30_000, failureTtlMs: 3_000, staleMs: 600_000, maxEntries: 3, now: () => time, ...options });
  return { cache, advance: (ms) => { time += ms; } };
}
const fail = async () => { throw new Error("database down"); };

test("a burst of readers of one store costs one load, reused until the TTL passes", async () => {
  const { cache, advance } = setup();
  let loads = 0;
  const load = async () => ({ id: "a", loads: ++loads });
  await Promise.all(Array.from({ length: 1000 }, () => cache.read("a", load)));
  assert.equal(loads, 1);
  advance(29_999);
  await cache.read("a", load);
  assert.equal(loads, 1);
  advance(1);
  assert.equal((await cache.read("a", load)).loads, 2);
});

test("stores never share an answer", async () => {
  const { cache } = setup();
  assert.equal(await cache.read("a", async () => "menu a"), "menu a");
  assert.equal(await cache.read("b", async () => "menu b"), "menu b");
  assert.equal(await cache.read("a", fail), "menu a");
});

test("a failed refresh serves the last good value, and tries again only after the pause", async () => {
  const { cache, advance } = setup();
  await cache.read("a", async () => "old");
  advance(30_000);
  assert.equal(await cache.read("a", fail), "old");
  assert.equal(await cache.read("a", async () => "new"), "old", "within the pause the database is left alone");
  advance(3_000);
  assert.equal(await cache.read("a", async () => "new"), "new");
});

test("without a usable value the failure reaches the caller and is not kept", async () => {
  const { cache, advance } = setup();
  await assert.rejects(cache.read("a", fail), /database down/);
  advance(3_000);
  assert.equal(await cache.read("a", async () => "back"), "back");
  advance(630_000);
  await assert.rejects(cache.read("a", fail), /database down/, "too old to show");
});

test("forget drops only the matching store, and a load that began before the change", async () => {
  const { cache } = setup();
  await cache.read("a", async () => "a1");
  await cache.read("b", async () => "b1");
  cache.forget((key) => key === "a");
  assert.equal(await cache.read("a", async () => "a2"), "a2");
  assert.equal(await cache.read("b", async () => "b2"), "b1");

  let finish;
  const early = cache.read("c", () => new Promise((resolve) => { finish = resolve; }));
  cache.forget((key) => key === "c");
  finish("before the edit");
  assert.equal(await early, "before the edit");
  assert.equal(await cache.read("c", async () => "after the edit"), "after the edit");
});

test("a refresh in flight during forget cannot bring the old data back", async () => {
  const { cache, advance } = setup();
  await cache.read("a", async () => "a1");
  advance(30_000);
  let finish;
  const early = cache.read("a", () => new Promise((resolve) => { finish = resolve; }));
  cache.forget((key) => key === "a");
  finish("before the edit");
  await early;
  assert.equal(await cache.read("a", async () => "after the edit"), "after the edit");
});

test("the number of entries is bounded; the least recently used leaves first", async () => {
  const { cache } = setup();
  for (const key of ["a", "b", "c"]) await cache.read(key, async () => key);
  await cache.read("a", fail);
  await cache.read("d", async () => "d");
  assert.equal(await cache.read("a", async () => "reloaded"), "a");
  assert.equal(await cache.read("b", async () => "reloaded"), "reloaded");
});
