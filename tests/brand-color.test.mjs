import assert from "node:assert/strict";
import { test } from "node:test";
import { brandColorStyle, normalizeBrandColor, whiteTextContrast } from "../src/lib/brand-color.ts";

test("brand colours are normalised to lower-case #rrggbb, the format the database accepts", () => {
  assert.equal(normalizeBrandColor("#E91E63"), "#e91e63");
  assert.equal(normalizeBrandColor(" e91e63 "), "#e91e63");
  for (const value of ["", "#fff", "#e91e6", "#e91e633", "red", "#gg0000", null, undefined, 123]) assert.equal(normalizeBrandColor(value), null);
});

test("a brand colour sets the three storefront variables; none keeps the preset", () => {
  const style = brandColorStyle("#e91e63");
  assert.equal(style["--accent"], "#e91e63");
  assert.equal(style["--green"], "#690e2d");
  assert.equal(style["--theme-soft"], "#fde9ef");
  assert.deepEqual(brandColorStyle(null), {});
  assert.deepEqual(brandColorStyle("not a colour"), {});
});

test("white text contrast: black is maximal, white minimal, presets stay readable", () => {
  assert.equal(Math.round(whiteTextContrast("#000000")), 21);
  assert.equal(whiteTextContrast("#ffffff"), 1);
  assert.ok(whiteTextContrast("#156fec") >= 4.5);
  assert.ok(whiteTextContrast("#ffd54f") < 4.5);
});
