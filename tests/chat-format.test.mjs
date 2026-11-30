import assert from "node:assert/strict";
import { test } from "node:test";
import { chatDayLabel, chatLayout } from "../src/components/chat/chat-format.ts";

// 2026-11-30 10:00 in Vietnam (UTC+7).
const now = Date.parse("2026-11-30T03:00:00Z");

test("day labels use Vietnam time", () => {
  assert.equal(chatDayLabel("2026-11-30T01:00:00Z", now), "Hôm nay");
  assert.equal(chatDayLabel("2026-11-29T17:30:00Z", now), "Hôm nay"); // 17:30 UTC on the 29th = 00:30 on the 30th in Vietnam
  assert.equal(chatDayLabel("2026-11-29T05:00:00Z", now), "Hôm qua");
  assert.equal(chatDayLabel("2026-11-20T05:00:00Z", now), "20/11/2026");
});

test("messages from the same side within 5 minutes are grouped", () => {
  const first = { sender_role: "admin", created_at: "2026-11-30T02:00:00Z" };
  assert.deepEqual(chatLayout(first, undefined, now), { newDay: true, grouped: false });
  assert.deepEqual(chatLayout({ sender_role: "admin", created_at: "2026-11-30T02:04:00Z" }, first, now), { newDay: false, grouped: true });
  assert.deepEqual(chatLayout({ sender_role: "admin", created_at: "2026-11-30T02:06:00Z" }, first, now), { newDay: false, grouped: false });
  assert.deepEqual(chatLayout({ sender_role: "merchant", created_at: "2026-11-30T02:01:00Z" }, first, now), { newDay: false, grouped: false });
});

test("a new day always starts a new group", () => {
  const late = { sender_role: "admin", created_at: "2026-11-29T16:58:00Z" }; // 23:58 on the 29th in Vietnam
  assert.deepEqual(chatLayout({ sender_role: "admin", created_at: "2026-11-29T17:01:00Z" }, late, now), { newDay: true, grouped: false });
});
