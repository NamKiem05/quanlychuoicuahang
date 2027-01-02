import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { csvCell, customerKey, customerQuery, customersSheet, isCustomerKey, readCustomerFilters } from "../src/lib/customers.ts";

test("a customer is a phone number: +84 and 0 forms are the same customer", () => {
  assert.equal(customerKey("+84 912 345 678"), "0912345678");
  assert.equal(customerKey("0912.345.678"), "0912345678");
  assert.equal(customerKey("84912345678"), "0912345678");
  assert.equal(customerKey("02838 123 456"), "02838123456");
  assert.equal(customerKey(null), "");
  assert.equal(isCustomerKey("0912345678"), true);
  assert.equal(isCustomerKey("12ab"), false);
  assert.equal(isCustomerKey("1234567"), false);
});

test("the SQL key function follows the same rule", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202612060010_store_customers.sql", import.meta.url), "utf8");
  assert.match(sql, /when d like '84%' and length\(d\) = 11 then '0' \|\| substr\(d, 3\)/);
  assert.match(sql, /has_store_permission\(p_store, 'marketing.manage'\)/);
});

test("filters from the URL fall back to the defaults", () => {
  assert.deepEqual(readCustomerFilters({}), { q: "", segment: "all", sort: "spent", page: 1 });
  assert.deepEqual(readCustomerFilters({ q: "  Lan ", segment: "loyal", sort: "recent", page: "3" }), { q: "Lan", segment: "loyal", sort: "recent", page: 3 });
  assert.deepEqual(readCustomerFilters({ segment: "toString", sort: "__proto__", page: "-1" }), { q: "", segment: "all", sort: "spent", page: 1 });
  assert.equal(customerQuery({ q: "", segment: "all", sort: "spent", page: 1 }), "");
  assert.equal(customerQuery({ q: "Lan", segment: "new", sort: "orders", page: 2 }), "?q=Lan&segment=new&sort=orders&page=2");
});

test("CSV cells cannot run as formulas; the sheet keeps names and phones as typed", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+84912"), "\"'+84912\"");
  assert.equal(csvCell("Lan"), "\"Lan\"");
  const sheet = customersSheet([{ key: "0912345678", name: "@Lan", phone: "0912345678", email: null, orders: 3, spent: 150000, delivery_orders: 1,
    first_at: "2026-11-01T03:00:00Z", last_at: "2026-12-05T03:00:00Z", has_account: false, is_new: false, is_loyal: true, is_lapsed: false }]);
  assert.equal(sheet.rows[0].length, sheet.columns.length);
  assert.deepEqual(sheet.rows[0], ["@Lan", "0912345678", null, 3, 150000, 1, "2026-11-01T03:00:00Z", "2026-12-05T03:00:00Z", "Khách quen", "Không"]);
});
