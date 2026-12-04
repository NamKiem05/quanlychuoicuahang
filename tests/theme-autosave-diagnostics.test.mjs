import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

test("autosave traces failure stages without logging payloads or credentials", async t => {
  const server = "data:text/javascript,export const createClient = () => globalThis.autosaveTestClient();";
  const stubs = new Map([
    ["@/lib/supabase/server", server],
    ["@/lib/platform-account", new URL("../src/lib/platform-account.ts", import.meta.url).href],
    ["@/lib/platform-permissions", new URL("../src/lib/platform-permissions.ts", import.meta.url).href],
    ["@/lib/theme-version-management", new URL("../src/lib/theme-version-management.ts", import.meta.url).href],
    ["@/lib/theme-studio", "data:text/javascript,export const readThemeManifest = x => x; export const themeFamilies = {}; export const themeIdPattern = /^[a-f0-9-]{36}$/;"],
    ["next/cache", "data:text/javascript,export function revalidatePath() {}"],
    ["next/navigation", "data:text/javascript,export function redirect() { throw new Error('redirect'); }"],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(stubs.get(specifier) ?? specifier, context);
    },
  });
  let action;
  try {
    ({ autosaveThemeDraft: action } = await import("../src/app/admin/themes/actions.ts"));
  } finally {
    hooks.deregister();
  }

  const logs = [];
  const capture = (...args) => {
    assert.equal(args.length, 1);
    const [line] = args;
    assert.match(line, /^theme\.draft\.save \{/);
    logs.push(JSON.parse(line.slice("theme.draft.save ".length)));
  };
  t.mock.method(console, "info", capture);
  t.mock.method(console, "warn", capture);
  const theme = "b3d7362e-3309-4f64-b950-c42da2bd613d";
  const requestIds = new Set();
  const secret = "fixture-credential-and-manifest";
  const cases = [
    ["session", "session_check_failed", "unavailable"],
    ["admin", "admin_check_failed", "unavailable"],
    ["PGRST202", "rpc_failed", "unavailable", 404],
    ["42883", "rpc_failed", "unavailable", 404],
    ["42501", "rpc_failed", "unavailable", 403],
    ["40001", "rpc_failed", "conflict", 409],
    ["22023", "rpc_failed", "invalid", 400],
    ["transport", "rpc_failed", "unavailable", 0],
    ["exception", "rpc_failed", "unavailable"],
    ["success", "rpc_completed", "passed", 200],
  ];

  try {
    for (const [scenario, step, outcome, status] of cases) {
      globalThis.autosaveTestClient = () => ({
        auth: { getClaims: async () => scenario === "session"
          ? { data: null, error: { code: "bad_jwt", status: 401, message: secret } }
          : { data: { claims: { sub: secret } } } },
        rpc: async name => {
          if (name === "growdesk_session_status") return { data: { status: "active" } };
          if (name === "my_platform_permissions") return { data: scenario !== "admin" ? ["content.manage"] : [] };
          if (name === "is_platform_admin") return { data: scenario !== "admin" };
          if (name === "has_support_ticket_permission") return { data: false };
          assert.equal(name, "admin_autosave_theme");
          if (scenario === "success") return { data: 1, status };
          if (scenario === "exception") throw new TypeError(secret);
          return { status, statusText: secret, error: { code: scenario,
            message: scenario === "PGRST202" ? `schema cache ${secret}` : secret, details: secret, hint: secret } };
        },
      });
      const response = await action(theme, 0, { fixture: secret });
      assert.deepEqual(response, outcome === "passed" ? { revision: 1 } : { error: outcome });
      const entries = logs.splice(0);
      const event = entries.find(entry => entry.step === step);
      assert.ok(event, scenario);
      assert.equal(entries[0].step, "action_received");
      assert.equal(entries.at(-1).step, "response_returned");
      assert.equal(entries.at(-1).result, outcome);
      assert.ok(entries.every(entry => entry.requestId === event.requestId && entry.themeId === theme
        && Number.isFinite(entry.durationMs) && Number.isFinite(Date.parse(entry.timestamp))));
      assert.ok(!requestIds.has(event.requestId));
      requestIds.add(event.requestId);
      assert.ok(!JSON.stringify(entries).includes(secret));
      if (scenario === "PGRST202") {
        assert.equal(event.safeErrorCode, "PGRST202");
        assert.equal(event.httpStatus, 404);
        assert.equal(event.message, "schema_cache");
        assert.equal(event.details, "redacted");
      }
      if (scenario === "transport") assert.equal(event.errorClass, "network_transport");
      if (scenario === "exception") assert.equal(event.exceptionClass, "TypeError");
    }
  } finally {
    delete globalThis.autosaveTestClient;
  }
});
