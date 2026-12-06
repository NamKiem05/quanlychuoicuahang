import assert from "node:assert/strict";
import { test } from "node:test";
import { kitchenWaitLevel, minutesWaited, summarizeKitchenItems, waitedLabel } from "../src/lib/kitchen-board.ts";

const now = Date.parse("2026-12-06T12:00:00Z");

test("minutes waited count whole minutes and never go below zero", () => {
  assert.equal(minutesWaited("2026-12-06T11:45:30Z", now), 14);
  assert.equal(minutesWaited("2026-12-06T12:00:40Z", now), 0);
  assert.equal(minutesWaited("not a date", now), 0);
});

test("tickets turn late at 15 minutes and overdue at 25", () => {
  assert.equal(kitchenWaitLevel(0), "fresh");
  assert.equal(kitchenWaitLevel(14), "fresh");
  assert.equal(kitchenWaitLevel(15), "late");
  assert.equal(kitchenWaitLevel(24), "late");
  assert.equal(kitchenWaitLevel(25), "overdue");
});

test("waited label reads naturally", () => {
  assert.equal(waitedLabel(0), "vừa đặt");
  assert.equal(waitedLabel(7), "7 phút");
  assert.equal(waitedLabel(75), "1 giờ 15 phút");
});

test("the dish summary adds portions per dish and options, most first", () => {
  assert.deepEqual(summarizeKitchenItems([
    { product_name_snapshot: "Phở bò", quantity: 1 },
    { product_name_snapshot: "Trà sữa (Kích cỡ: Lớn)", quantity: 2 },
    { product_name_snapshot: "Phở bò ", quantity: 2 },
    { product_name_snapshot: "Trà sữa (Kích cỡ: Vừa)", quantity: 1 },
    { product_name_snapshot: "Bánh mì", quantity: 3 },
  ]), [
    { snapshot: "Bánh mì", quantity: 3 },
    { snapshot: "Phở bò", quantity: 3 },
    { snapshot: "Trà sữa (Kích cỡ: Lớn)", quantity: 2 },
    { snapshot: "Trà sữa (Kích cỡ: Vừa)", quantity: 1 },
  ]);
});

test("the dish summary skips empty names and invalid quantities", () => {
  assert.deepEqual(summarizeKitchenItems([
    { product_name_snapshot: " ", quantity: 1 },
    { product_name_snapshot: "Cơm", quantity: 0 },
    { product_name_snapshot: "Cơm", quantity: 1.5 },
    { product_name_snapshot: "Cơm", quantity: 2 },
  ]), [{ snapshot: "Cơm", quantity: 2 }]);
});
