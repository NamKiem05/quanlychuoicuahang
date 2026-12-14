import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/navigation") {
      const source = 'export const notFound = () => { throw new Error("not-found"); };';
      return nextResolve(`data:text/javascript,${encodeURIComponent(source)}`, context);
    }
    return nextResolve(specifier, context);
  },
});

const features = ["retail", "ghn", "customDomains", "themeStudio", "serviceInvoices", "comingSoon"];
let loads = 0;

/** The switch is read once at module load, so each case imports a fresh copy with the env it needs. */
async function load(value) {
  if (value === undefined) delete process.env.NEXT_PUBLIC_FOOD_ONLY_MVP;
  else process.env.NEXT_PUBLIC_FOOD_ONLY_MVP = value;
  return import(`../src/lib/mvp-features.ts?case=${++loads}`);
}

test("food-only MVP is on by default and switches every non-MVP feature off", async () => {
  const mvp = await load(undefined);
  assert.equal(mvp.foodOnlyMvp, true);
  for (const feature of features) {
    assert.equal(mvp.featureEnabled(feature), false, feature);
    assert.throws(() => mvp.requireFeature(feature), /not-found/, feature);
  }
});

test("promotion codes and reviews stay available in the food MVP", async () => {
  const mvp = await load(undefined);
  // Reviews were turned back on 2026-12-09 (one review per completed order).
  for (const feature of ["promotions", "reviews"]) {
    assert.equal(mvp.featureEnabled(feature), true, feature);
    assert.doesNotThrow(() => mvp.requireFeature(feature), feature);
  }
});

test("NEXT_PUBLIC_FOOD_ONLY_MVP=false turns every feature back on", async () => {
  const mvp = await load("false");
  assert.equal(mvp.foodOnlyMvp, false);
  for (const feature of features) {
    assert.equal(mvp.featureEnabled(feature), true, feature);
    assert.doesNotThrow(() => mvp.requireFeature(feature), feature);
  }
});

test("any value other than false keeps the MVP scope", async () => {
  const mvp = await load("true");
  assert.equal(mvp.featureEnabled("retail"), false);
});

test.after(() => {
  delete process.env.NEXT_PUBLIC_FOOD_ONLY_MVP;
  hooks.deregister();
});
