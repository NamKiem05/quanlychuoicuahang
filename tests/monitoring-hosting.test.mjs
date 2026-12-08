import assert from "node:assert/strict";
import { test } from "node:test";
import { serverlessHost, supabaseDashboardLinks } from "../src/lib/monitoring/hosting.ts";

test("Vercel is recognised only by VERCEL=1", () => {
  assert.equal(serverlessHost({ VERCEL: "1" }), "vercel");
  for (const env of [{}, { VERCEL: "" }, { VERCEL: "0" }, { VERCEL_ENV: "production" }]) assert.equal(serverlessHost(env), null);
});

test("the Supabase reports link points at the project behind the API URL", () => {
  assert.deepEqual(supabaseDashboardLinks("https://abcdefghijklmnopqrst.supabase.co"), {
    project: "https://supabase.com/dashboard/project/abcdefghijklmnopqrst",
    reports: "https://supabase.com/dashboard/project/abcdefghijklmnopqrst/reports",
    found: true,
  });
});

test("an unknown or custom API URL falls back to the dashboard home", () => {
  for (const url of ["", "not a url", "https://api.example.com", "https://abc.supabase.co", "https://abcdefghijklmnopqrst.supabase.co.evil.com"]) {
    assert.deepEqual(supabaseDashboardLinks(url), { project: "https://supabase.com/dashboard", reports: "https://supabase.com/dashboard", found: false });
  }
});
