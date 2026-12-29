import assert from "node:assert/strict";
import { test } from "node:test";
import { appVisibility, cleanAppHideReason } from "../src/lib/store-app-visibility.ts";

test("who decides whether a store is in the app", () => {
  assert.equal(appVisibility({ status: "active", showInApp: true, blocked: false }), "shown");
  assert.equal(appVisibility({ status: "active", showInApp: false, blocked: false }), "owner");
  assert.equal(appVisibility({ status: "paused", showInApp: true, blocked: false }), "inactive");
  for (const status of ["active", "paused", "draft"]) assert.equal(appVisibility({ status, showInApp: false, blocked: true }), "admin");
});

test("the reason is trimmed and has a sensible length", () => {
  assert.equal(cleanAppHideReason("  Ảnh món \n không đúng  "), "Ảnh món không đúng");
  for (const value of ["", "    ", "abc", "x".repeat(301), null, 5]) assert.equal(cleanAppHideReason(value), null);
});
