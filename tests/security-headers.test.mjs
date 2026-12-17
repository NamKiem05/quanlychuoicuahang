import assert from "node:assert/strict";
import { test } from "node:test";
import { contentSecurityPolicy, securityHeaders } from "../src/lib/security-headers.ts";
import { parseCspReports } from "../src/lib/csp-report.ts";

const env = {
  NODE_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_APP_URL: "https://growdesk.vn",
};

const header = (headers, key) => headers.find((item) => item.key === key)?.value;
const directive = (policy, name) => policy.split("; ").find((part) => part.startsWith(`${name} `));

test("baseline headers are always sent", () => {
  const headers = securityHeaders(env);
  assert.equal(header(headers, "X-Content-Type-Options"), "nosniff");
  assert.equal(header(headers, "X-Frame-Options"), "DENY");
  assert.equal(header(headers, "Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(header(headers, "Cross-Origin-Opener-Policy"), "same-origin");
  assert.match(header(headers, "Permissions-Policy"), /geolocation=\(self\)/);
  assert.match(header(headers, "Permissions-Policy"), /camera=\(\)/);
});

test("CSP is Report-Only unless CSP_MODE=enforce", () => {
  assert.ok(header(securityHeaders(env), "Content-Security-Policy-Report-Only"));
  assert.equal(header(securityHeaders(env), "Content-Security-Policy"), undefined);
  const enforced = header(securityHeaders({ ...env, CSP_MODE: "enforce" }), "Content-Security-Policy");
  assert.ok(enforced?.includes("upgrade-insecure-requests"));
});

test("CSP allows Supabase over https and wss, blocks framing, plugins and eval in production", () => {
  const policy = contentSecurityPolicy(env, { dev: false, enforce: false });
  assert.equal(directive(policy, "connect-src"), "connect-src 'self' https://growdesk.vn https://abc.supabase.co wss://abc.supabase.co");
  assert.equal(directive(policy, "frame-ancestors"), "frame-ancestors 'none'");
  assert.equal(directive(policy, "object-src"), "object-src 'none'");
  assert.ok(!policy.includes("unsafe-eval"));
  assert.ok(!/(^|\s)\*(\s|;|$)/.test(policy), "no bare wildcard source");
  assert.ok(directive(policy, "form-action").includes("https://sandbox.vnpayment.vn"));
  assert.ok(!policy.includes("upgrade-insecure-requests"));
});

test("configured VNPAY page replaces the sandbox; malformed URLs are ignored", () => {
  const policy = contentSecurityPolicy({ ...env, VNPAY_PAYMENT_URL: "https://pay.vnpay.vn/vpcpay.html", NEXT_PUBLIC_SUPABASE_URL: "not a url" }, { dev: false, enforce: false });
  assert.equal(directive(policy, "form-action"), "form-action 'self' https://growdesk.vn https://pay.vnpay.vn");
  assert.equal(directive(policy, "connect-src"), "connect-src 'self' https://growdesk.vn");
});

test("dev allows eval and the local hot-reload socket", () => {
  const policy = contentSecurityPolicy({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }, { dev: true, enforce: false });
  assert.ok(directive(policy, "script-src").includes("'unsafe-eval'"));
  assert.ok(directive(policy, "connect-src").includes("ws://127.0.0.1:54321"));
});

test("reports keep only directive, origins and path (no query strings)", () => {
  const legacy = parseCspReports({ "csp-report": { "document-uri": "https://growdesk.vn/reset-password?token=secret", "violated-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js?u=1", "source-file": "inline" } });
  assert.deepEqual(legacy, [{ directive: "script-src-elem", blocked: "https://evil.example", page: "/reset-password", source: "inline", disposition: "" }]);
  const modern = parseCspReports([{ type: "csp-violation", body: { documentURL: "https://growdesk.vn/a?b=c", effectiveDirective: "img-src", blockedURL: "data:image/png;base64,AAA", disposition: "report" } }, { type: "deprecation", body: {} }]);
  assert.deepEqual(modern, [{ directive: "img-src", blocked: "data", page: "/a", source: "", disposition: "report" }]);
  assert.deepEqual(parseCspReports("nope"), []);
  assert.deepEqual(parseCspReports({ "csp-report": { "violated-directive": "<script>" } }), []);
});
