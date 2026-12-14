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

function load(sendMail) {
  const labels = loadModule("../src/lib/security/alert-labels.ts", {});
  return loadModule("../src/lib/security/alert-mail.ts", {
    "server-only": {},
    "./alert-labels": labels,
    "@/lib/email/smtp": { applicationMailer: async () => ({ from: { address: "noreply@growdesk.test" }, transporter: { sendMail } }) },
  });
}
const alert = { id: 7, created_at: "2026-12-14T10:00:00Z", kind: "login_burst_ip", severity: "high", title: "Nhiều lần đăng nhập sai từ một địa chỉ IP", detail: { ip: "203.0.113.7", failures_15m: 10 } };
function db(finishes, claimed = [alert]) {
  return {
    rpc(name, args) {
      if (name === "security_claim_alert_notifications") return Promise.resolve({ data: claimed, error: null });
      if (name === "monitor_alert_recipients") return Promise.resolve({ data: [{ email: "admin@growdesk.test" }], error: null });
      if (name === "security_finish_alert_notification") {
        finishes.push(args);
        return { abortSignal: () => Promise.resolve({ error: null }) };
      }
      throw new Error("unexpected rpc " + name);
    },
  };
}

test("a new security alert is emailed once to the admins in Bcc and marked sent", async () => {
  const sent = [];
  const finishes = [];
  const { dispatchSecurityAlerts } = load(async (message) => sent.push(message));
  const result = await dispatchSecurityAlerts(db(finishes));
  assert.deepEqual(result, { sent: 1, failed: 0, error: null });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].bcc, ["admin@growdesk.test"]);
  assert.match(sent[0].subject, /Cảnh báo an ninh \(cao\)/);
  assert.match(sent[0].text, /IP 203\.0\.113\.7 đăng nhập sai 10 lần/);
  assert.deepEqual(finishes, [{ p_id: 7, p_error: null }]);
});

test("a failed email is recorded so a later run retries it", async () => {
  const finishes = [];
  const { dispatchSecurityAlerts } = load(async () => { throw new Error("smtp down"); });
  const result = await dispatchSecurityAlerts(db(finishes));
  assert.deepEqual(result, { sent: 0, failed: 1, error: null });
  assert.equal(finishes.length, 1);
  assert.equal(typeof finishes[0].p_error, "string");
});

test("nothing claimed means no email", async () => {
  let called = false;
  const { dispatchSecurityAlerts } = load(async () => { called = true; });
  assert.deepEqual(await dispatchSecurityAlerts(db([], [])), { sent: 0, failed: 0, error: null });
  assert.equal(called, false);
});
