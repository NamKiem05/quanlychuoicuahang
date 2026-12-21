import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { actionLabel, activityGroups, detailLines } from "../src/lib/admin/activity-labels.ts";

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("every logged admin action has a Vietnamese label and a known group", () => {
  const source = files("src/app/admin").map((file) => readFileSync(file, "utf8")).join("\n");
  const literal = [...source.matchAll(/recordAdminActivity\([^,]+,\s*["']([a-z_]+\.[a-z_]+)["']/g)].map((m) => m[1]);
  const templated = [
    ...["hide", "keep", "show"].map((d) => `review.${d}`),
    ...["publish", "retire", "draft", "delete"].map((o) => `plan.${o}`),
    "payment.refund", "payment.dismiss", "monitoring.grant_read", "monitoring.revoke_read", "monitoring.rule_create", "monitoring.rule_update",
    "content.faq_create", "content.faq_update",
    ...["publish", "pause", "resume", "activate", "deactivate", "duplicate", "delete", "restore"].map((a) => `content.seasonal_theme_${a}`),
    ...["toggle", "publish", "draft", "item_update", "item_add", "item_toggle", "item_delete", "item_move"].map((a) => `content.mobile_home_${a}`), "plan.create", "plan.update", "category.create", "category.update",
    ...["create", "update", "lock", "unlock", "remove_two_factor", "change_email"].map((a) => `account.${a}`),
  ];
  assert.ok(literal.length >= 30, `expected many literal actions, found ${literal.length}`);
  for (const action of [...literal, ...templated]) {
    assert.notEqual(actionLabel(action), action, `missing label for ${action}`);
    assert.ok(Object.hasOwn(activityGroups, action.split(".")[0]), `missing group for ${action}`);
  }
});

test("detail lines are readable", () => {
  assert.deepEqual(detailLines({ to: "paused", amount_vnd: 120000, enabled: true, fields: ["name", "phone"] }), [
    { label: "Thành", value: "Tạm dừng" },
    { label: "Số tiền", value: "120.000 ₫" },
    { label: "Bật", value: "Có" },
    { label: "Trường", value: "name, phone" },
  ]);
  assert.deepEqual(detailLines(null), []);
});
