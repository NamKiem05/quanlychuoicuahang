import assert from "node:assert/strict";
import { test } from "node:test";
import { seasonalImageMaxSide } from "../src/lib/seasonal-themes.ts";

test("theme pictures are stored at about the size a phone shows them", () => {
  // Full-width pictures: a 1080 px screen.
  for (const key of ["banner", "scene", "box_background", "illustration", "edge", "divider", "tabbar", "tabbar_background"]) assert.equal(seasonalImageMaxSide(key), 1080, key);
  // The wallpaper is tall.
  assert.equal(seasonalImageMaxSide("background"), 1920);
  // Stickers, corners and tab icons are small on screen.
  for (const key of ["logo", "icon", "corner_left", "corner_right", "section_badge", "section_badge_3", "tab_home", "tab_account"]) assert.equal(seasonalImageMaxSide(key), 256, key);
  assert.equal(seasonalImageMaxSide("decoration"), 384);
  assert.equal(seasonalImageMaxSide("thumbnail"), 720);
});

test("a home section's own pictures follow their slot", () => {
  assert.equal(seasonalImageMaxSide("box-discounted_products"), 1080);
  assert.equal(seasonalImageMaxSide("cornerl-discounted_products"), 256);
  assert.equal(seasonalImageMaxSide("cornerr-categories"), 256);
});
