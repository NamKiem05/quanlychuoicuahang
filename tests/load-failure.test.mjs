import assert from "node:assert/strict";
import test from "node:test";
import { loadFailure } from "../src/lib/load-failure.ts";
import { sessionUnavailableResponse } from "../src/lib/auth/session-unavailable.ts";

function capture(run) {
  const original = console.error, lines = [];
  console.error = (...parts) => lines.push(parts.join(" "));
  try { return { result: run(), lines }; } finally { console.error = original; }
}

test("the cause is logged as step, code and status", () => {
  const { result, lines } = capture(() => loadFailure("store", "Không tải được cửa hàng.", { code: "57014" }, 500));
  assert.equal(result.message, "Không tải được cửa hàng.");
  assert.deepEqual(lines, ["load failed: step=store code=57014 status=500"]);
});

test("messages, details and odd codes never reach the log", () => {
  const { lines } = capture(() => loadFailure("store", "Lỗi", { code: "a@b.vn 0901234567", message: "secret", details: "secret" }, 0));
  assert.deepEqual(lines, ["load failed: step=store code=none status=0"]);
});

test("a missing cause is still logged", () => {
  const { lines } = capture(() => loadFailure("account", "Lỗi"));
  assert.deepEqual(lines, ["load failed: step=account code=none status=unknown"]);
});

test("a failed session check answers 503: a page with a retry for browsers, short text otherwise", () => {
  const ask = (method, accept) => sessionUnavailableResponse({ method, headers: new Headers({ accept }) });
  const page = ask("GET", "text/html,application/xhtml+xml");
  assert.equal(page.init.status, 503);
  assert.equal(page.init.headers["Cache-Control"], "no-store");
  assert.match(page.init.headers["Content-Type"], /^text\/html/);
  assert.match(page.body, /<a href="">Thử lại<\/a>/);
  assert.doesNotMatch(page.body, /<script|BRAND/);
  for (const other of [ask("GET", "*/*"), ask("POST", "text/html")]) {
    assert.equal(other.init.status, 503);
    assert.match(other.init.headers["Content-Type"], /^text\/plain/);
  }
});
