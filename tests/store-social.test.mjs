import assert from "node:assert/strict";
import test from "node:test";
import { normalizeFacebook, normalizeZalo } from "../src/lib/store-social.ts";

test("Zalo accepts phone numbers and zalo.me links", () => {
  assert.deepEqual(normalizeZalo(""), { ok: true, value: null });
  assert.deepEqual(normalizeZalo("0352 134 496"), { ok: true, value: "https://zalo.me/0352134496" });
  assert.deepEqual(normalizeZalo("+84352134496"), { ok: true, value: "https://zalo.me/0352134496" });
  assert.deepEqual(normalizeZalo("zalo.me/0352134496/"), { ok: true, value: "https://zalo.me/0352134496" });
  assert.deepEqual(normalizeZalo("https://zalo.me/g/abc123"), { ok: true, value: "https://zalo.me/g/abc123" });
});

test("Zalo rejects other sites and scripts", () => {
  assert.deepEqual(normalizeZalo("https://evil.com/zalo.me"), { ok: false });
  assert.deepEqual(normalizeZalo("javascript:alert(1)"), { ok: false });
  assert.deepEqual(normalizeZalo("https://zalo.me/"), { ok: false });
  assert.deepEqual(normalizeZalo("12345"), { ok: false });
});

test("Facebook keeps page links and profile ids, drops tracking", () => {
  assert.deepEqual(normalizeFacebook(""), { ok: true, value: null });
  assert.deepEqual(normalizeFacebook("facebook.com/minoquan"), { ok: true, value: "https://www.facebook.com/minoquan" });
  assert.deepEqual(normalizeFacebook("https://m.facebook.com/minoquan/?ref=share"), { ok: true, value: "https://www.facebook.com/minoquan" });
  assert.deepEqual(normalizeFacebook("https://www.facebook.com/profile.php?id=1000123&ref=x"), { ok: true, value: "https://www.facebook.com/profile.php?id=1000123" });
  assert.deepEqual(normalizeFacebook("fb.com/minoquan"), { ok: true, value: "https://www.facebook.com/minoquan" });
});

test("Facebook rejects other sites", () => {
  assert.deepEqual(normalizeFacebook("https://facebook.com.evil.com/x"), { ok: false });
  assert.deepEqual(normalizeFacebook("https://facebook.com/"), { ok: false });
  assert.deepEqual(normalizeFacebook("javascript:alert(1)"), { ok: false });
});
