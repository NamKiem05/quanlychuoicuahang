// Writes supabase/.temp/drift-check.sql: one read-only query to paste into the Supabase SQL Editor.
//
//   node scripts/db-drift-sql.mjs        (npm run db:drift-sql)
//
// Migrations are applied by hand, so a database can miss one, or run an older version of a function
// that a later migration replaced. The query compares the live database with the latest state of
// supabase/migrations: each public function by the md5 of its body, each policy and trigger by name.
// It lists the differences and ends with a summary row ("0 problem(s)" = in step).
// Not checked: grants, column types, constraints, functions written without a dollar-quoted body.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const md5 = (text) => createHash("md5").update(text).digest("hex");
// Argument lists are compared without defaults and spacing; a drop names types only, so it matches by count.
const normalizeArgs = (args) => args.toLowerCase().replace(/\s+/g, " ").replace(/\s*default[^,]*/g, "").trim();
const argCount = (args) => (args.trim() ? args.split(",").length : 0);

const statement = new RegExp([
  /create\s+(?:or\s+replace\s+)?function\s+public\.(?<fn>\w+)\s*\((?<args>[\s\S]*?)\)\s*returns\s[\s\S]*?\bas\s+(?<tag>\$\w*\$)(?<body>[\s\S]*?)\k<tag>/.source,
  /drop\s+function\s+(?:if\s+exists\s+)?public\.(?<dropFn>\w+)\s*(?<dropArgs>\([^)]*\))?/.source,
  /create\s+policy\s+"?(?<policy>[\w ]+?)"?\s+on\s+(?<policySchema>\w+)\.(?<policyTable>\w+)/.source,
  /drop\s+policy\s+(?:if\s+exists\s+)?"?(?<dropPolicy>[\w ]+?)"?\s+on\s+(?<dropPolicySchema>\w+)\.(?<dropPolicyTable>\w+)/.source,
  // A trigger's table is the first "on schema.table" after its name (auth.users for signup triggers).
  /create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+(?<trigger>\w+)[\s\S]*?\son\s+(?<triggerSchema>\w+)\.(?<triggerTable>\w+)/.source,
  /drop\s+trigger\s+(?:if\s+exists\s+)?(?<dropTrigger>\w+)\s+on\s+(?<dropTriggerSchema>\w+)\.(?<dropTriggerTable>\w+)/.source,
  /drop\s+table\s+(?:if\s+exists\s+)?public\.(?<dropTable>\w+)/.source,
].join("|"), "gi");

/**
 * Migration 202612040004 re-creates admin functions from their live definition (pg_get_functiondef, then
 * regexp_replace, then execute) instead of spelling them out. The same replacements, read from that file,
 * give the body those functions have afterwards.
 */
function applyLiveRewrites(text, migration, functions) {
  if (!text.includes("pg_get_functiondef(proc.oid)")) return;
  const rewrite = (name, change) => {
    for (const [key, value] of functions) {
      if (!key.startsWith(`${name}|`)) continue;
      const body = change(value.body);
      if (body !== value.body) functions.set(key, { migration, body, md5: md5(body) });
    }
  };
  const mapping = text.match(/mapping jsonb := jsonb_build_object\(([\s\S]*?)\n {2}\);/);
  for (const [, permission, list] of mapping?.[1].matchAll(/'([\w.]+)',\s*jsonb_build_array\(([^)]*)\)/g) ?? []) {
    for (const [, name] of list.matchAll(/'(\w+)'/g)) {
      rewrite(name, (body) => body.replace(/(public\.)?is_platform_admin\(\)/g, `public.has_platform_permission('${permission}')`));
    }
  }
  const support = text.match(/p\.proname in \(([^)]*)\) loop\s*definition := pg_get_functiondef\(proc\.oid\);\s*execute regexp_replace\(definition, '\(\\w\+\\\.\)\?role_code/);
  for (const [, name] of support?.[1].matchAll(/'(\w+)'/g) ?? []) {
    rewrite(name, (body) => body.replace(/(\w+\.)?role_code\s*=\s*'support_admin'/g, "'support.manage' = any (public.platform_role_permissions($1role_code))"));
  }
}

/** Latest functions, policies and triggers after applying every migration in order. */
export function expectedSchema(migrationsDir) {
  const files = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort();
  const functions = new Map(); // name|args -> { migration, body, md5 }
  const policies = new Map(); // schema.table|name -> migration
  const triggers = new Map(); // schema.table|name -> migration
  for (const migration of files) {
    const text = readFileSync(join(migrationsDir, migration), "utf8").replace(/\r\n/g, "\n");
    for (const { groups: g } of text.matchAll(statement)) {
      if (g.fn) functions.set(`${g.fn.toLowerCase()}|${normalizeArgs(g.args)}`, { migration, body: g.body, md5: md5(g.body) });
      else if (g.dropFn) {
        const name = g.dropFn.toLowerCase();
        for (const key of [...functions.keys()]) {
          if (key.startsWith(`${name}|`) && (!g.dropArgs || argCount(normalizeArgs(g.dropArgs.slice(1, -1))) === argCount(key.split("|")[1]))) functions.delete(key);
        }
      } else if (g.policy) policies.set(`${g.policySchema}.${g.policyTable}|${g.policy}`.toLowerCase(), migration);
      else if (g.dropPolicy) policies.delete(`${g.dropPolicySchema}.${g.dropPolicyTable}|${g.dropPolicy}`.toLowerCase());
      else if (g.trigger) triggers.set(`${g.triggerSchema}.${g.triggerTable}|${g.trigger}`.toLowerCase(), migration);
      else if (g.dropTrigger) triggers.delete(`${g.dropTriggerSchema}.${g.dropTriggerTable}|${g.dropTrigger}`.toLowerCase());
      else if (g.dropTable) {
        const table = g.dropTable.toLowerCase();
        for (const key of [...policies.keys()]) if (key.startsWith(`public.${table}|`)) policies.delete(key);
        for (const key of [...triggers.keys()]) if (key.startsWith(`public.${table}|`)) triggers.delete(key);
      }
    }
    applyLiveRewrites(text, migration, functions);
  }
  return { lastMigration: files.at(-1), functions, policies, triggers };
}

const quote = (value) => `'${value.replace(/'/g, "''")}'`;

/** The read-only check query for the migrations in `migrationsDir`. */
export function driftCheckSql(migrationsDir) {
  const { lastMigration, functions, policies, triggers } = expectedSchema(migrationsDir);
  const fnRows = [...functions].map(([key, { migration, md5: hash }]) => `(${quote(migration)}, ${quote(key.split("|")[0])}, ${quote(hash)})`);
  const policyRows = [...policies].map(([key, migration]) => {
    const [table, name] = key.split("|");
    const [schema, relation] = table.split(".");
    return `(${quote(migration)}, ${quote(schema)}, ${quote(relation)}, ${quote(name)})`;
  });
  const triggerRows = [...triggers].map(([key, migration]) => {
    const [table, name] = key.split("|");
    const [schema, relation] = table.split(".");
    return `(${quote(migration)}, ${quote(schema)}, ${quote(relation)}, ${quote(name)})`;
  });
  return `-- GrowDesk schema drift check (read-only), generated by npm run db:drift-sql from supabase/migrations up to ${lastMigration}.
-- Paste the whole file into the Supabase SQL Editor and run it. Only the summary row = the database matches the migrations.
-- "(old body)": the function exists but is not the version of that migration (it was not run, or was changed by hand).
with expected_functions(migration, name, body_md5) as (values
  ${fnRows.join(",\n  ")}
), expected_policies(migration, schema_name, table_name, policy_name) as (values
  ${policyRows.join(",\n  ")}
), expected_triggers(migration, schema_name, table_name, trigger_name) as (values
  ${triggerRows.join(",\n  ")}
), problems as (
  select f.migration, 'function ' || f.name || case when exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f.name
    ) then ' (old body)' else ' (missing)' end as problem
  from expected_functions f
  where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = f.name and md5(replace(p.prosrc, chr(13), '')) = f.body_md5)
  union all
  select e.migration, 'policy ' || e.policy_name || ' on ' || e.schema_name || '.' || e.table_name || ' (missing)'
  from expected_policies e
  where not exists (select 1 from pg_policies p
    where p.schemaname = e.schema_name and p.tablename = e.table_name and lower(p.policyname) = e.policy_name)
  union all
  select e.migration, 'trigger ' || e.trigger_name || ' on ' || e.schema_name || '.' || e.table_name || ' (missing)'
  from expected_triggers e
  where not exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = e.schema_name and c.relname = e.table_name and t.tgname = e.trigger_name and not t.tgisinternal)
)
select migration, problem from problems
union all
select 'schema drift check', (select count(*) from problems)::text
  || ' problem(s); checked ${fnRows.length} functions, ${policyRows.length} policies, ${triggerRows.length} triggers'
order by 1, 2;
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const out = join(root, "supabase", ".temp", "drift-check.sql");
  const sql = driftCheckSql(join(root, "supabase", "migrations"));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, sql);
  console.log(`${relative(root, out)}: ${sql.match(/checked .*'/)[0].slice(0, -1)}`);
  console.log("Paste the whole file into the Supabase SQL Editor; only the summary row means no drift.");
}
