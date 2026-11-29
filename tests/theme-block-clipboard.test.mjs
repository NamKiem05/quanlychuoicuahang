import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

// src/lib modules import siblings without an extension (the app bundler resolves them).
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const sibling = specifier.startsWith("./") && !/\.[a-z]+$/.test(specifier) && context.parentURL?.includes("/src/lib/");
    return nextResolve(sibling ? `${specifier}.ts` : specifier, context);
  },
});
const { readBlockClipboard, writeBlockClipboard } = await import("../src/lib/theme-block-clipboard.ts");
const { createBuilderBlock, readThemeBlock } = await import("../src/lib/theme-pages.ts");
hooks.deregister();

const id = "81000000-0000-4000-8000-000000000010";
const fresh = "81000000-0000-4000-8000-000000000011";
function memoryStore() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), data };
}

test("a copied block is pasted with a new id and keeps content and design", () => {
  const store = memoryStore();
  const block = { ...createBuilderBlock("text", id), appearance: { background: "#ffffff", marginTop: 16 } };
  assert.equal(writeBlockClipboard(block, store), true);
  const pasted = readBlockClipboard(fresh, store);
  assert.equal(pasted.id, fresh);
  assert.deepEqual({ ...pasted, id }, block);
});

test("clipboard data edited by hand is validated again before pasting", () => {
  const store = memoryStore();
  assert.equal(readBlockClipboard(fresh, store), null, "empty clipboard");
  for (const raw of [
    "not json",
    JSON.stringify({ version: 2, block: createBuilderBlock("text", id) }),
    JSON.stringify({ version: 1, block: { ...createBuilderBlock("text", id), appearance: { marginTop: 999 } } }),
    JSON.stringify({ version: 1, block: { ...createBuilderBlock("text", id), kind: "unknown" } }),
    JSON.stringify({ version: 1, block: { ...createBuilderBlock("text", id), extra: true } }),
  ]) {
    store.setItem("growdesk:theme-block-clipboard", raw);
    assert.equal(readBlockClipboard(fresh, store), null, raw.slice(0, 60));
  }
});

test("writing fails softly when storage is unavailable", () => {
  const store = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  assert.equal(writeBlockClipboard(createBuilderBlock("text", id), store), false);
});

test("readThemeBlock applies the page rules to a single block", () => {
  assert.ok(readThemeBlock(createBuilderBlock("hero", id)));
  assert.equal(readThemeBlock({ ...createBuilderBlock("hero", id), id: "not-a-uuid" }), null);
  assert.equal(readThemeBlock(null), null);
});
