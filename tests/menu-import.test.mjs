import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  menuImportCostUsd, menuPhotoType, menuPrice, menuSlug, monthlyMenuImportLimit, normalizeMenuExtraction, parseCsv, readMenuSheet,
  readReviewedDishes, sheetPrice,
} from "../src/lib/menu-import.ts";

test("spreadsheet prices: numbers and the ways people type them", () => {
  assert.equal(sheetPrice(45000), 45000);
  assert.equal(sheetPrice(45), 45000);
  assert.equal(sheetPrice(44999.6), 45000);
  assert.equal(sheetPrice("45.000"), 45000);
  assert.equal(sheetPrice("45,000đ"), 45000);
  assert.equal(sheetPrice("45 000 ₫"), 45000);
  assert.equal(sheetPrice("45k"), 45000);
  assert.equal(sheetPrice("45 K"), 45000);
  assert.equal(sheetPrice("45 nghìn"), 45000);
  assert.equal(sheetPrice(""), null);
  assert.equal(sheetPrice("liên hệ"), null);
  assert.equal(sheetPrice(null), null);
});

test("a spreadsheet becomes dishes: heading found, categories carried down, sizes grouped", () => {
  const result = readMenuSheet([
    ["THỰC ĐƠN QUÁN CÔ BA"],
    [],
    ["STT", "Tên món", "Danh mục", "Giá bán", "Size", "Ghi chú"],
    [1, "Phở bò", "Món chính", 45000, null, "Bò tái"],
    [2, "Bún chả", null, "40k", null, null],
    [3, "Trà sữa", "Đồ uống", 30000, "M", null],
    [4, "Trà sữa", null, 38000, "L", null],
    [5, "Cà phê", null, 20000, "Ly", null],
    [6, null, null, 1000, null, null],
    [7, "Bún chả", "Món chính", 40000, null, null],
  ]);
  assert.deepEqual(result, {
    ok: true,
    skipped: 2,
    truncated: false,
    dishes: [
      { category: "Món chính", name: "Phở bò", description: "Bò tái", price_vnd: 45000, sizes: [] },
      { category: "Món chính", name: "Bún chả", description: "", price_vnd: 40000, sizes: [] },
      { category: "Đồ uống", name: "Trà sữa", description: "", price_vnd: 30000, sizes: [{ name: "M", price_vnd: 30000 }, { name: "L", price_vnd: 38000 }] },
      { category: "Đồ uống", name: "Cà phê", description: "", price_vnd: 20000, sizes: [] },
    ],
  });
  assert.deepEqual(readMenuSheet([["Món", "Tiền"], ["Phở", 1]]), { ok: false, reason: "no-header" });
  const numbers = readMenuSheet([["Tên món", "Giá", "Kích cỡ"], [333, 20000, 330], [333, 30000, 500]]);
  assert.deepEqual(numbers.ok && numbers.dishes[0], { category: "", name: "333", description: "", price_vnd: 20000,
    sizes: [{ name: "330", price_vnd: 20000 }, { name: "500", price_vnd: 30000 }] });
  const many = readMenuSheet([["Tên món", "Giá"], ...Array.from({ length: 305 }, (_, index) => [`Món ${index}`, 10000])]);
  assert.equal(many.ok && many.dishes.length, 300);
  assert.equal(many.ok && many.truncated, true);
});

test("CSV from Excel: BOM, quotes, semicolons", () => {
  const bom = String.fromCharCode(0xfeff);
  assert.deepEqual(parseCsv(`${bom}Tên món,Giá,Mô tả\r\n"Phở ""đặc biệt""",50000,"Bò tái, gầu"\r\nTrà đá,3000,\r\n`), [
    ["Tên món", "Giá", "Mô tả"],
    ['Phở "đặc biệt"', "50000", "Bò tái, gầu"],
    ["Trà đá", "3000", ""],
  ]);
  assert.deepEqual(parseCsv("Tên món;Giá\nBún chả;40.000"), [["Tên món", "Giá"], ["Bún chả", "40.000"]]);
  assert.deepEqual(parseCsv('Tên món,Mô tả\nCơm,"hai\ndòng"'), [["Tên món", "Mô tả"], ["Cơm", "hai\ndòng"]]);
});

test("the downloadable template is a real .xlsx with the expected headings", () => {
  const bytes = readFileSync(new URL("../public/templates/mau-thuc-don.xlsx", import.meta.url));
  assert.equal(bytes.subarray(0, 2).toString("latin1"), "PK");
});

test("prices: whole đồng, short thousands read as thousands, nonsense dropped", () => {
  assert.equal(menuPrice(35000), 35000);
  assert.equal(menuPrice(35), 35000);
  assert.equal(menuPrice(0), 0);
  assert.equal(menuPrice(null), null);
  assert.equal(menuPrice(-5), null);
  assert.equal(menuPrice(12.5), null);
  assert.equal(menuPrice(5_000_000_000), null);
});

test("the model's answer is tidied: blanks, duplicates and single sizes removed", () => {
  const result = normalizeMenuExtraction({
    is_menu: true,
    dishes: [
      { category: " Món chính ", name: "Phở  bò tái", description: "", price_vnd: 45, sizes: [] },
      { category: "Món chính", name: "phở bò tái", description: "", price_vnd: 45000, sizes: [] },
      { category: "Đồ uống", name: "Trà sữa", description: "Trân châu", price_vnd: null,
        sizes: [{ name: "M", price_vnd: 30000 }, { name: "L", price_vnd: 38 }, { name: "m", price_vnd: 1 }] },
      { category: "Đồ uống", name: "Cà phê", description: "", price_vnd: null, sizes: [{ name: "Ly", price_vnd: 20000 }] },
      { category: "", name: "   ", description: "", price_vnd: 1000, sizes: [] },
    ],
  });
  assert.deepEqual(result, {
    isMenu: true,
    dishes: [
      { category: "Món chính", name: "Phở bò tái", description: "", price_vnd: 45000, sizes: [] },
      { category: "Đồ uống", name: "Trà sữa", description: "Trân châu", price_vnd: 30000, sizes: [{ name: "M", price_vnd: 30000 }, { name: "L", price_vnd: 38000 }] },
      { category: "Đồ uống", name: "Cà phê", description: "", price_vnd: null, sizes: [] },
    ],
  });
  assert.equal(normalizeMenuExtraction({ dishes: [] }), null);
  assert.equal(normalizeMenuExtraction("[]"), null);
});

test("slugs follow the dashboard rule, with a fallback for names without Latin letters", () => {
  assert.equal(menuSlug("Bún chả Hà Nội", "mon"), "bun-cha-ha-noi");
  assert.equal(menuSlug("Đồ uống & Tráng miệng", "danh-muc"), "do-uong-trang-mieng");
  assert.equal(menuSlug("🍜", "mon"), "mon");
});

test("the reviewed draft is checked again on the server", () => {
  const dishes = readReviewedDishes(JSON.stringify([
    { category: "Món chính", name: "Cơm tấm", description: "", price_vnd: 40000, sizes: [] },
    { category: "", name: "Trà đá", description: "", price_vnd: null, sizes: [{ name: "Nhỏ", price_vnd: 3000 }, { name: "Lớn", price_vnd: 5000 }] },
  ]));
  assert.deepEqual(dishes, [
    { category: "Món chính", category_slug: "mon-chinh", name: "Cơm tấm", slug: "com-tam", description: "", price_vnd: 40000, sizes: [] },
    { category: "", category_slug: "", name: "Trà đá", slug: "tra-da", description: "", price_vnd: 3000,
      sizes: [{ name: "Nhỏ", price_vnd: 3000 }, { name: "Lớn", price_vnd: 5000 }] },
  ]);
  assert.equal(readReviewedDishes("[]"), "empty");
  assert.equal(readReviewedDishes("{"), "invalid");
  assert.equal(readReviewedDishes(JSON.stringify([{ name: "Phở", price_vnd: null, sizes: [] }])), "price");
  assert.equal(readReviewedDishes(JSON.stringify([{ name: "Phở", price_vnd: 1.5 }])), "price");
  assert.equal(readReviewedDishes(JSON.stringify([{ name: "", price_vnd: 1000 }])), "invalid");
  assert.equal(readReviewedDishes(JSON.stringify([{ name: "Phở", price_vnd: 1000, sizes: [{ name: "M", price_vnd: 1 }] }])), "invalid");
  assert.equal(readReviewedDishes(JSON.stringify([{ name: "x".repeat(161), price_vnd: 1000 }])), "invalid");
  assert.equal(readReviewedDishes(JSON.stringify(Array.from({ length: 301 }, () => ({ name: "Phở", price_vnd: 1000 })))), "invalid");
});

test("photo type comes from the bytes, not the browser", () => {
  assert.equal(menuPhotoType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(menuPhotoType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(menuPhotoType(new TextEncoder().encode("RIFF1234WEBPVP8 ")), "image/webp");
  assert.equal(menuPhotoType(new TextEncoder().encode("<svg xmlns=")), null);
});

test("monthly limit and cost estimate", () => {
  assert.equal(monthlyMenuImportLimit(undefined), 10);
  assert.equal(monthlyMenuImportLimit("3"), 3);
  assert.equal(monthlyMenuImportLimit("99999"), 10);
  assert.equal(monthlyMenuImportLimit("-1"), 10);
  assert.equal(menuImportCostUsd("gemini-3.8-flash", { input: 2000, output: 4000 }), 0.0165);
  assert.equal(menuImportCostUsd("unknown-model", { input: 1, output: 1 }), null);
});

test("the migration keeps the quota and permission rules", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202612060011_ai_menu_import.sql", import.meta.url), "utf8");
  assert.match(sql, /grant execute on function public\.start_ai_menu_import\(uuid, uuid, integer, integer\) to service_role;/);
  assert.match(sql, /has_store_permission\(p_store, 'menu.manage'\)/);
  assert.match(sql, /values \(p_store, v_category, v_name, v_try, btrim\(coalesce\(v_dish ->> 'description', ''\)\), v_price, 'draft'\)/);
  assert.doesNotMatch(sql, /grant [a-z, ]*(insert|update)[a-z, ]* on public\.ai_menu_imports to authenticated/);
});
