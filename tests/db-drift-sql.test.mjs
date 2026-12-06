import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { driftCheckSql, expectedSchema } from "../scripts/db-drift-sql.mjs";

const md5 = (text) => createHash("md5").update(text).digest("hex");

test("the drift check expects the latest definition of each function, policy and trigger", () => {
  const dir = mkdtempSync(join(tmpdir(), "drift-"));
  try {
    writeFileSync(join(dir, "001_first.sql"), [
      "create function public.add_one(p integer) returns integer language sql as $$ select p + 1 $$;",
      "create function public.gone() returns void language sql as $$ select 1 $$;",
      "create function public.keep(a int, b int default 2) returns int language sql as $q$ select a $q$;",
      "create policy orders_read on public.orders for select using (true);",
      "create trigger orders_touch before update on public.orders for each row execute function public.touch();",
      "create function public.touch() returns trigger language plpgsql as $$ begin return new; end; $$;",
    ].join("\r\n"));
    writeFileSync(join(dir, "002_second.sql"), [
      "create or replace function public.add_one(p integer)\nreturns integer language sql as $$ select p + 2 $$;",
      "drop function if exists public.gone();",
      "drop policy if exists orders_read on public.orders;",
      "create policy \"Orders read\" on public.orders for select using (true);",
      "drop trigger if exists orders_touch on public.orders;",
    ].join("\n"));

    const schema = expectedSchema(dir);
    assert.deepEqual([...schema.functions.keys()].sort(), ["add_one|p integer", "keep|a int, b int", "touch|"]);
    const addOne = schema.functions.get("add_one|p integer");
    assert.deepEqual({ migration: addOne.migration, md5: addOne.md5 }, { migration: "002_second.sql", md5: md5(" select p + 2 ") });
    assert.equal(schema.functions.get("keep|a int, b int").md5, md5(" select a "));
    assert.equal(schema.functions.get("touch|").md5, md5(" begin return new; end; "), "CRLF read as LF");
    assert.deepEqual([...schema.policies.keys()], ["public.orders|orders read"]);
    assert.equal(schema.triggers.size, 0);

    const sql = driftCheckSql(dir);
    assert.match(sql, /up to 002_second\.sql/);
    assert.match(sql, /checked 3 functions, 1 policies, 0 triggers/);
    assert.match(sql, /md5\(replace\(p\.prosrc, chr\(13\), ''\)\)/);
    assert.doesNotMatch(sql, /'gone'/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the real migrations produce a check that covers the latest menu order function", () => {
  const schema = expectedSchema(fileURLToPath(new URL("../supabase/migrations", import.meta.url)));
  assert.equal(schema.functions.get("reorder_menu|p_store uuid, p_categories uuid[], p_products uuid[]")?.migration, "202612060012_menu_sort_order.sql");
  assert.ok(schema.policies.size > 100);

  // 202612040004 rewrites admin functions from their live definition: the expected body follows it.
  const monitor = schema.functions.get("monitor_can_read|");
  assert.equal(monitor.migration, "202612040004_platform_role_permissions.sql");
  assert.match(monitor.body, /public\.has_platform_permission\('monitoring\.view'\)/);
  assert.doesNotMatch(monitor.body, /is_platform_admin/);
  assert.match(schema.functions.get("get_support_staff|").body, /'support\.manage' = any \(public\.platform_role_permissions\(/);

  // Signup triggers live on auth.users, not on the public table named later in the file.
  assert.ok(schema.triggers.has("auth.users|auth_user_created_profile"));
  assert.ok(![...schema.triggers.keys()].some((key) => key.endsWith("|auth_user_created_profile") && !key.startsWith("auth.users|")));
});
