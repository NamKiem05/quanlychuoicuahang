import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inMenuOrder } from "../src/lib/menu-order.ts";

test("dishes come in menu order, and in the old order before the migration", async () => {
  const calls = [];
  const ordered = await inMenuOrder(async (sortOrderColumn) => { calls.push(sortOrderColumn); return { data: ["a"], error: null }; });
  assert.deepEqual(ordered, { data: ["a"], error: null });
  assert.deepEqual(calls, [true]);

  calls.length = 0;
  const fallback = await inMenuOrder(async (sortOrderColumn) => {
    calls.push(sortOrderColumn);
    return sortOrderColumn ? { data: null, error: { code: "42703" } } : { data: ["b"], error: null };
  });
  assert.deepEqual(fallback, { data: ["b"], error: null });
  assert.deepEqual(calls, [true, false]);

  const otherError = await inMenuOrder(async () => ({ data: null, error: { code: "42501" } }));
  assert.deepEqual(otherError, { data: null, error: { code: "42501" } });
});

test("the migration keeps today's order, appends new rows and checks menu.manage", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202612060012_menu_sort_order.sql", import.meta.url), "utf8");
  assert.match(sql, /add column if not exists sort_order integer not null default 0/);
  assert.match(sql, /partition by store_id, category_id order by created_at desc, id/);
  assert.match(sql, /before insert or update of category_id on public\.products/);
  assert.match(sql, /before insert on public\.categories/);
  assert.match(sql, /has_store_permission\(p_store, 'menu\.manage'\)/);
  assert.match(sql, /security invoker/);
  assert.match(sql, /c\.store_id = p_store/);
  assert.match(sql, /p\.store_id = p_store/);
  assert.match(sql, /revoke all on function public\.reorder_menu\(uuid, uuid\[\], uuid\[\]\) from public, anon;/);
});
