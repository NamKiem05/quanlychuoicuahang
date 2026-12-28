import assert from "node:assert/strict";
import { test } from "node:test";
import { ownerChangeLines, ownerChangeTone, ownerChangeValue, ownerChangeVerb, ownerTableLabels } from "../src/lib/store-change-log.ts";

test("price update reads as old → new money", () => {
  assert.deepEqual(ownerChangeLines("products", "update", { price_vnd: { old: 50000, new: 55000 } }),
    [{ label: "Giá", from: "50.000đ", to: "55.000đ" }]);
  assert.equal(ownerChangeTone("products", { price_vnd: {} }), "price");
});

test("values are translated, ids and images never shown raw", () => {
  assert.equal(ownerChangeValue("products", "status", "archived"), "Đã ẩn");
  assert.equal(ownerChangeValue("store_staff_invitations", "status", "pending"), "Chờ trả lời");
  assert.equal(ownerChangeValue("store_members", "staff_role", "cashier"), "Thu ngân");
  assert.equal(ownerChangeValue("products", "category_id", "6f1c2a8e-1b2c-4d3e-8f90-123456789abc"), "Đã chọn");
  assert.equal(ownerChangeValue("products", "image_url", "https://example.com/a.webp"), "Có ảnh");
  assert.equal(ownerChangeValue("stores", "order_hours", { mon: [] }), "Đã cập nhật");
  assert.equal(ownerChangeValue("store_payment_methods", "is_enabled", false), "Không");
});

test("added rows skip empty values; staff rows use their own verbs", () => {
  assert.deepEqual(ownerChangeLines("store_promotions", "insert", { code: "SALE10", usage_limit: null, discount_type: "percent" }),
    [{ label: "Mã", from: null, to: "SALE10" }, { label: "Kiểu giảm", from: null, to: "Giảm theo %" }]);
  assert.equal(ownerChangeVerb("store_members", "delete"), "Gỡ");
  assert.equal(ownerChangeVerb("store_staff_invitations", "insert"), "Mời");
  assert.equal(ownerChangeTone("store_payment_methods", {}), "sensitive");
});

test("stock rows read in plain words", () => {
  assert.equal(ownerChangeValue("inventory_receipts", "status", "confirmed"), "Đã xác nhận");
  assert.equal(ownerChangeValue("inventory_issues", "kind", "spoiled"), "Nguyên liệu hỏng");
  assert.deepEqual(ownerChangeLines("inventory_ingredients", "update", { reference_price_vnd: { old: 120000, new: 150000 } }),
    [{ label: "Giá mua tham khảo", from: "120.000đ", to: "150.000đ" }]);
});

test("recipe rows read in plain words", () => {
  assert.equal(ownerChangeValue("inventory_recipes", "kind", "prep"), "Bán thành phẩm");
  assert.equal(ownerChangeValue("product_costs", "method", "recipe"), "Theo công thức");
  assert.deepEqual(ownerChangeLines("inventory_recipes", "update", { yield_qty: { old: 10, new: 20 } }),
    [{ label: "Sản lượng mỗi mẻ", from: "10", to: "20" }]);
});

test("the sales switch reads in plain words", () => {
  assert.equal(ownerChangeLines("inventory_warehouses", "update", { sales_since: { old: null, new: "2026-12-24T01:00:00+00:00" } })[0].label, "Tự trừ kho theo đơn từ");
});

test("a transfer reads as a stock document", () => {
  assert.equal(ownerTableLabels.inventory_transfers, "Phiếu điều chuyển kho");
  assert.equal(ownerChangeLines("inventory_transfers", "insert", { transferred_on: "2026-12-24" })[0].label, "Ngày điều chuyển");
});

test("dates and the app switch of a promotion code read in plain words", () => {
  assert.deepEqual(ownerChangeLines("store_promotions", "insert", { starts_on: "2026-12-28", is_public: true }),
    [{ label: "Bắt đầu", from: null, to: "28/12/2026" }, { label: "Hiện trên app", from: null, to: "Có" }]);
});
