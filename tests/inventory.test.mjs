import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanIngredientCode, daysUntil, foodCostLevel, foodCostPercent, formatQuantity, formatStock, formatUnitCost, parseQuantity, parseWaste,
  readDocumentLines, readIngredientFilter, readRecipeLines, withWaste,
  readIngredientSheet, stockErrorMessage, stockLevel, validateIngredient,
} from "../src/lib/inventory.ts";

test("quantities typed the Vietnamese way", () => {
  assert.equal(parseQuantity("1,5"), "1.5");
  assert.equal(parseQuantity("1.5"), "1.5");
  assert.equal(parseQuantity("1.000"), "1000");
  assert.equal(parseQuantity("1.250,75"), "1250.75");
  assert.equal(parseQuantity(" 2 500 "), "2500");
  assert.equal(parseQuantity("0,250"), "0.25");
  assert.equal(parseQuantity("007"), "7");
  assert.equal(parseQuantity("0"), null);
  assert.equal(parseQuantity("0", { allowZero: true }), "0");
  assert.equal(parseQuantity("1,2345"), null);
  assert.equal(parseQuantity("1,2345", { decimals: 6 }), "1.2345");
  assert.equal(parseQuantity("-3"), null);
  assert.equal(parseQuantity("abc"), null);
  assert.equal(parseQuantity("2000000000"), null);
  assert.equal(parseQuantity(""), null);
});

test("quantity and stock display", () => {
  assert.equal(formatQuantity(1250.5), "1.250,5");
  assert.equal(formatQuantity("0.125"), "0,125");
  assert.equal(formatStock(2500, "g", { unit: "kg", factor: 1000 }), "2.500 g (≈ 2,5 kg)");
  assert.equal(formatStock(30, "quả"), "30 quả");
  assert.equal(formatStock(0, "g", { unit: "kg", factor: 1000 }), "0 g");
  assert.equal(stockLevel(-5, 100), "negative");
  assert.equal(stockLevel(0, 100), "out");
  assert.equal(stockLevel(100, 100), "low");
  assert.equal(stockLevel(101, 100), "ok");
  assert.equal(stockLevel(5, 0), "ok");
  assert.equal(daysUntil("2026-12-25", "2026-12-23"), 2);
  assert.equal(daysUntil("2026-12-20", "2026-12-23"), -3);
  assert.equal(readIngredientFilter("low"), "low");
  assert.equal(readIngredientFilter("drop table"), "active");
});

test("ingredient form", () => {
  const ok = validateIngredient({ name: "  Thịt  gà ", code: "nl 01", base_unit: "g", purchase_unit: "kg", purchase_factor: "1.000",
    reference_price: "120.000đ", min_stock: "2.000", category: "Thịt" });
  assert.deepEqual(ok, { data: { code: "NL01", name: "Thịt gà", category: "Thịt", base_unit: "g", purchase_unit: "kg",
    purchase_factor: "1000", reference_price: "120000", min_stock: "2000", note: "" } });
  assert.equal(validateIngredient({ name: "Muối", base_unit: "g" }).data.min_stock, "0");
  assert.match(validateIngredient({ name: "A", base_unit: "g" }).error, /2 ký tự/);
  assert.match(validateIngredient({ name: "Muối", base_unit: "" }).error, /đơn vị/);
  assert.match(validateIngredient({ name: "Muối", base_unit: "g", purchase_unit: "kg" }).error, /bao nhiêu g/);
  assert.match(validateIngredient({ name: "Muối", base_unit: "g", purchase_factor: "1000" }).error, /đơn vị mua/);
  assert.match(validateIngredient({ name: "Muối", base_unit: "kg", purchase_unit: "KG", purchase_factor: "1" }).error, /phải khác/);
  assert.match(validateIngredient({ name: "Muối", code: "mã/1", base_unit: "g" }).error, /Mã nguyên liệu/);
  assert.match(validateIngredient({ name: "Muối", base_unit: "g", reference_price: "12,5k" }).error, /Giá/);
  assert.equal(cleanIngredientCode(""), null);
  assert.equal(cleanIngredientCode("-x"), false);
});

test("document lines from the line editor", () => {
  const id = "3f2c1b8e-1d2a-4b6c-9e8f-0a1b2c3d4e5f";
  assert.deepEqual(readDocumentLines(JSON.stringify([{ ingredient_id: id, unit: "purchase", quantity: "1,5", unit_price: "120.000", expiry_date: "2026-12-30" }]), true),
    { lines: [{ ingredient_id: id, unit: "purchase", quantity: "1.5", unit_price: "120000", expiry_date: "2026-12-30" }] });
  assert.deepEqual(readDocumentLines(JSON.stringify([{ ingredient_id: id, quantity: "2" }]), false), { lines: [{ ingredient_id: id, unit: "base", quantity: "2" }] });
  assert.match(readDocumentLines("[]", false).error, /ít nhất một/);
  assert.match(readDocumentLines("{", false).error, /không hợp lệ/);
  assert.match(readDocumentLines(JSON.stringify([{ ingredient_id: "x", quantity: "1" }]), false).error, /Dòng 1: hãy chọn/);
  assert.match(readDocumentLines(JSON.stringify([{ ingredient_id: id, quantity: "0" }]), false).error, /lớn hơn 0/);
  assert.match(readDocumentLines(JSON.stringify([{ ingredient_id: id, quantity: "1" }, { ingredient_id: id, quantity: "2" }]), false).error, /Dòng 2: nguyên liệu bị lặp/);
  assert.match(readDocumentLines(JSON.stringify([{ ingredient_id: id, quantity: "1", unit_price: "" }]), true).error, /đơn giá/);
});

test("ingredient import sheet", () => {
  const sheet = readIngredientSheet([
    ["Danh sách nguyên liệu"],
    ["Mã", "Tên nguyên liệu", "Nhóm", "Đơn vị tính", "Đơn vị mua", "Quy đổi", "Giá mua", "Tồn tối thiểu"],
    ["", "Thịt gà", "Thịt", "g", "kg", 1000, 120000, 2000],
    [],
    ["TR01", "Trứng", "Trứng", "quả", "", "", "3.000", ""],
    ["", "X", "", "g", "", "", "", ""],
  ]);
  assert.equal(sheet.ok, true);
  assert.equal(sheet.rows.length, 3);
  assert.deepEqual(sheet.rows[0], { row: 3, data: { code: "", name: "Thịt gà", category: "Thịt", base_unit: "g", purchase_unit: "kg",
    purchase_factor: "1000", reference_price: "120000", min_stock: "2000", note: "" } });
  assert.equal(sheet.rows[1].data.code, "TR01");
  assert.equal(sheet.rows[2].row, 6);
  assert.match(sheet.rows[2].error, /2 ký tự/);
  assert.deepEqual(readIngredientSheet([["Tên", "Giá"]]), { ok: false, reason: "no-header" });
});

test("database errors in plain words", () => {
  assert.match(stockErrorMessage({ code: "P0004", message: "insufficient stock: Thịt gà" }), /"Thịt gà"/);
  assert.match(stockErrorMessage({ code: "22023", message: "inactive ingredient on line 3" }), /Dòng 3: nguyên liệu đã ngừng/);
  assert.match(stockErrorMessage({ code: "42501" }), /không có quyền/);
  assert.match(stockErrorMessage({ code: "PGRST202" }), /202612230003/);
  assert.equal(stockErrorMessage(null, "x"), "x");
});

test("recipe waste and lines from the editor", () => {
  assert.equal(parseWaste(""), "0");
  assert.equal(parseWaste("12,5"), "12.5");
  assert.equal(parseWaste("99.99"), "99.99");
  assert.equal(parseWaste("100"), null);
  assert.equal(parseWaste("-1"), null);
  assert.equal(parseWaste("abc"), null);

  const beef = "i:11111111-1111-4111-8111-111111111111";
  const broth = "p:22222222-2222-4222-8222-222222222222";
  assert.deepEqual(readRecipeLines(JSON.stringify([
    { ref: beef, quantity: "100", waste_pct: "10" }, { ref: broth, quantity: "0,5", waste_pct: "" }, { ref: "", quantity: "", waste_pct: "" },
  ])), { lines: [
    { ingredient_id: "11111111-1111-4111-8111-111111111111", quantity: "100", waste_pct: "10" },
    { prep_id: "22222222-2222-4222-8222-222222222222", quantity: "0.5", waste_pct: "0" },
  ] });
  assert.match(readRecipeLines(JSON.stringify([{ ref: beef, quantity: "1" }, { ref: beef, quantity: "2" }])).error, /lặp/);
  assert.match(readRecipeLines(JSON.stringify([{ ref: "", quantity: "5" }])).error, /chọn nguyên liệu/);
  assert.match(readRecipeLines(JSON.stringify([{ ref: beef, quantity: "0" }])).error, /lớn hơn 0/);
  assert.match(readRecipeLines(JSON.stringify([{ ref: beef, quantity: "1", waste_pct: "100" }])).error, /hao hụt/);
  assert.match(readRecipeLines("[]").error, /ít nhất một/);
  assert.match(readRecipeLines("not json").error, /không hợp lệ/);
});

test("recipe cost figures", () => {
  assert.equal(Math.round(withWaste(100, 10) * 1000) / 1000, 110);
  assert.equal(withWaste(200, 0), 200);
  assert.equal(foodCostPercent(31_000, 65_000), 47.69);
  assert.equal(foodCostPercent(null, 65_000), null);
  assert.equal(foodCostPercent(10_000, 0), null);
  assert.equal(foodCostLevel(47.69), "high");
  assert.equal(foodCostLevel(36), "watch");
  assert.equal(foodCostLevel(30), "ok");
  assert.equal(foodCostLevel(null), null);
  assert.equal(formatUnitCost(0.35, "g"), "0,35 đ/g");
  assert.equal(formatUnitCost(250, "g"), "250 đ/g");
  assert.equal(formatUnitCost(1250.6, "kg"), "1.251 đ/kg");
});
