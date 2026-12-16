import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutsFor, sectionState, settingsProblem, sourcesFor, sectionTypes, specialPart } from "../src/lib/mobile-home.ts";

test("every section type has data sources and layouts the app draws", () => {
  for (const [type, info] of Object.entries(sectionTypes)) {
    assert.ok(sourcesFor[type]?.length, type);
    assert.ok(layoutsFor[info.kind]?.length, type);
  }
});

test("settings: only keys the type reads are allowed", () => {
  assert.equal(settingsProblem("featured_products", { dedupe: true, view_all: { type: "section" } }), null);
  assert.match(settingsProblem("featured_products", { window: "7d" }), /không dùng/);
  assert.equal(settingsProblem("best_selling_products", { window: "24h" }), null);
  assert.match(settingsProblem("best_selling_products", { window: "1y" }), /window/);
  assert.match(settingsProblem("new_stores", { days: 0 }), /days/);
});

test("settings: weights need all six and add up to 1", () => {
  const ok = { sales: 0.35, rating: 0.2, view: 0.15, distance: 0.15, favorite: 0.1, promotion: 0.05 };
  assert.equal(settingsProblem("for_you", { weights: ok }), null);
  assert.match(settingsProblem("for_you", { weights: { ...ok, sales: 0.5 } }), /tổng bằng 1/);
  assert.match(settingsProblem("for_you", { weights: { sales: 1 } }), /đủ 6/);
  assert.match(settingsProblem("for_you", { weights: { ...ok, views: 0.15 } }), /chỉ gồm/);
});

test("settings: time slots, including one past midnight", () => {
  const slot = (from, to, extra = {}) => ({ from, to, title: "Ăn đêm", keywords: ["cháo"], ...extra });
  assert.equal(settingsProblem("time_based", { timezone: "Asia/Ho_Chi_Minh", slots: [slot("21:00", "06:00")] }), null);
  assert.match(settingsProblem("time_based", { slots: [slot("25:00", "06:00")] }), /HH:MM/);
  assert.match(settingsProblem("time_based", { slots: [slot("06:00", "06:00")] }), /khác nhau/);
  assert.match(settingsProblem("time_based", { slots: [slot("06:00", "10:00", { keywords: [] })] }), /keywords/);
  assert.match(settingsProblem("time_based", { slots: [] }), /1–12/);
});

test("specialPart leaves out the settings that have their own fields", () => {
  assert.deepEqual(specialPart({ dedupe: true, empty_text: "x", radius_m: 3000, view_all: {}, window: "7d" }), { window: "7d" });
});

test("sectionState: draft, off, waiting, expired, live", () => {
  const now = Date.parse("2026-12-16T12:00:00Z");
  const base = { is_active: true, status: "published", start_at: null, end_at: null };
  assert.equal(sectionState({ ...base, status: "draft" }, now).state, "draft");
  assert.equal(sectionState({ ...base, is_active: false }, now).state, "off");
  assert.equal(sectionState({ ...base, start_at: "2026-12-17T00:00:00Z" }, now).state, "wait");
  assert.equal(sectionState({ ...base, end_at: "2026-12-16T11:00:00Z" }, now).text, "Hết hạn");
  assert.equal(sectionState(base, now).state, "on");
});
