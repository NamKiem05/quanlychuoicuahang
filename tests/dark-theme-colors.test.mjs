import { test } from "node:test";
import assert from "node:assert/strict";
import { darkColor, darkValue, parseColor, roleOf } from "../scripts/dark-theme/colors.mjs";
import { scopeSelector } from "../scripts/dark-theme/generate.mjs";

const lightness = (hex) => {
  const { r, g, b } = parseColor(hex);
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2 / 255;
};

test("light surfaces become dark, brand colours stay", () => {
  assert.ok(lightness(darkColor("#fff", "background")) < 0.15);
  assert.ok(lightness(darkColor("#f3f6fb", "background")) < 0.2);
  assert.equal(darkColor("#1b66d3", "background"), null);
});

test("tints keep their hue", () => {
  const green = parseColor(darkColor("#e3f6ee", "background"));
  assert.ok(green.g > green.r && green.g > green.b, "green tint stays green");
});

test("dark text becomes light, white text on buttons stays", () => {
  assert.ok(lightness(darkColor("#17243a", "text")) > 0.8);
  assert.equal(darkColor("#fff", "text"), null);
  const green = parseColor(darkColor("#14835a", "text"));
  assert.ok(green.g > green.r, "green text stays green");
});

test("light borders become dark lines", () => {
  assert.ok(lightness(darkColor("#e2e8f0", "border")) < 0.35);
});

test("alpha and functional colours", () => {
  assert.match(darkColor("rgb(255 255 255 / 92%)", "background"), /\/ 92%\)$/);
  assert.equal(darkColor("#17243a0a", "border"), null);
});

test("values with several colours", () => {
  const out = darkValue("linear-gradient(145deg, #f3f8ff, #fff 75%)", "background");
  assert.ok(out && !out.includes("#fff "));
  assert.equal(darkValue("none", "background"), null);
});

test("property roles", () => {
  assert.equal(roleOf("background"), "background");
  assert.equal(roleOf("border-left"), "border");
  assert.equal(roleOf("border-radius"), null);
  assert.equal(roleOf("--accent"), null);
  assert.equal(roleOf("color"), "text");
});

test("selectors are scoped to the dark dashboard shell", () => {
  assert.equal(scopeSelector(".products-hero h1"), 'html[data-theme="dark"] .admin-platform-shell .products-hero h1');
  assert.equal(scopeSelector(".admin-platform-shell .x"), 'html[data-theme="dark"] .admin-platform-shell .x');
  assert.equal(scopeSelector(".merchant-dashboard-shell.admin-platform-shell .x"), 'html[data-theme="dark"] .merchant-dashboard-shell.admin-platform-shell .x');
  assert.equal(scopeSelector("body"), null);
});

test("colour tokens take the role they are read in", async () => {
  const { customPropertyRole } = await import("../scripts/dark-theme/colors.mjs");
  assert.equal(customPropertyRole("--tables-ink", new Set(["text"])), "text");
  assert.equal(customPropertyRole("--b", new Set(["background"])), "background");
  // A brand colour read both as a surface and as text is kept as it is.
  assert.equal(customPropertyRole("--business-blue", new Set(["background", "text"])), null);
  // Not read in the sources: from the name.
  assert.equal(customPropertyRole("--card-line"), "border");
  assert.equal(customPropertyRole("--green"), null);
});
