import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);

function loadModule(path, dependencies) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => dependencies[name] ?? require(name), exports);
  return exports;
}

test("collector waits for every probe sample before evaluating and reports a failed write", async (t) => {
  const previousToken = process.env.MONITOR_COLLECTOR_TOKEN;
  process.env.MONITOR_COLLECTOR_TOKEN = "test-token";
  t.after(() => {
    if (previousToken === undefined) delete process.env.MONITOR_COLLECTOR_TOKEN;
    else process.env.MONITOR_COLLECTOR_TOKEN = previousToken;
  });
  const stored = new Set();
  const probe = (source) => async (_timeout, save) => save({ source });
  const { POST } = loadModule("../src/app/api/monitoring/collect/route.ts", {
    "next/server": { after() {} },
    "@/lib/supabase/admin": { createAdminClient: () => ({
      rpc: async (name) => {
        assert.equal(name, "monitor_evaluate");
        assert.deepEqual(stored, new Set(["database", "service"]));
        return { error: null };
      },
    }) },
    "@/lib/monitoring/adapters": { exportSample() {} },
    "@/lib/monitoring/collector": { persistSample: async ({ source }) => {
      await new Promise((resolve) => setImmediate(resolve));
      stored.add(source);
      return source === "database";
    } },
    "@/lib/monitoring/probes": { probeDataApi: probe("database"), probeSupabase: probe("service") },
    "@/lib/monitoring/alerts": { dispatchIncidentAlerts: async () => ({ sent: 0, failed: 0, unconfirmed: 0, error: null }) },
    "@/lib/security/alert-mail": { dispatchSecurityAlerts: async () => ({ sent: 0, failed: 0, error: null }) },
  });
  const response = await POST(new Request("http://localhost/api/monitoring/collect", {
    method: "POST",
    headers: { authorization: "Bearer test-token" },
  }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    samplesStored: false, evaluated: true, alerts: { sent: 0, failed: 0, unconfirmed: 0, error: null },
    securityAlerts: { sent: 0, failed: 0, error: null },
  });
});

for (const [failures, confirmed] of [[1, true], [3, false]]) {
  test(`SMTP sends once when the database rejects ${failures} acknowledgement writes`, async () => {
    let writes = 0;
    const sentMessages = [];
    const incident = { id: "incident", created_at: "2026-12-05T00:00:00Z", rule_name: "API latency", severity: "high" };
    const { dispatchIncidentAlerts } = loadModule("../src/lib/monitoring/alerts.ts", {
      "server-only": {},
      "@/lib/email/smtp": { applicationMailer: async () => ({
        from: { address: "test@example.test" },
        transporter: { sendMail: async (message) => sentMessages.push(message) },
      }) },
    });
    const result = await dispatchIncidentAlerts({
      rpc(name, args) {
        if (name === "monitor_claim_notifications") return Promise.resolve({ data: [incident] });
        if (name === "monitor_alert_recipients") return Promise.resolve({ data: [{ email: "admin@example.test" }] });
        assert.equal(name, "monitor_finish_notification");
        assert.deepEqual(args, { target: incident.id, error_text: null });
        return { abortSignal: async () => ({ error: ++writes <= failures ? new Error("write failed") : null }) };
      },
    });
    assert.equal(writes, confirmed ? 2 : 3);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].messageId, "<monitor-incident-incident@example.test>");
    assert.deepEqual(result, {
      sent: confirmed ? 1 : 0, failed: 0, unconfirmed: confirmed ? 0 : 1,
      error: confirmed ? null : "notification_status_unconfirmed",
    });
  });
}
