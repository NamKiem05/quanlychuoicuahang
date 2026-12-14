import test from "node:test";
import assert from "node:assert/strict";
import { alertSummary } from "../src/lib/security/alert-labels.ts";

test("bank account change shows masked accounts and who changed it", () => {
  const text = alertSummary({ kind: "bank_account_changed", detail: { store_name: "Mino Quán", operation: "update", by_email: "owner@x.vn", old_bank: "VCB", old_account: "••••6789", new_bank: "VCB", new_account: "••••8877", new_name: "NGUYEN A" } });
  assert.equal(text, "Mino Quán: tài khoản nhận chuyển khoản đã được sửa bởi owner@x.vn. Trước: VCB ••••6789. Sau: VCB ••••8877 (NGUYEN A).");
});

test("failed sign-in bursts name the address or account", () => {
  assert.match(alertSummary({ kind: "login_burst_ip", detail: { ip: "203.0.113.7", failures_15m: 10 } }), /IP 203\.0\.113\.7 đăng nhập sai 10 lần/);
  assert.match(alertSummary({ kind: "login_burst_email", detail: { email: "a@b.vn", failures_15m: 5, is_staff: true } }), /a@b\.vn \(quản trị\)/);
  assert.match(alertSummary({ kind: "mfa_burst", detail: { email: "a@b.vn", failures_15m: 5 } }), /có thể đã bị lộ/);
});

test("role changes say what was granted or removed", () => {
  assert.equal(alertSummary({ kind: "admin_role_changed", detail: { table: "platform_admins", operation: "insert", email: "x@y.vn", by_email: "z@y.vn" } }), "x@y.vn được cấp quyền quản trị viên nền tảng bởi z@y.vn.");
  assert.equal(alertSummary({ kind: "admin_role_changed", detail: { table: "platform_staff_roles", operation: "delete", email: "x@y.vn", role: "support" } }), "x@y.vn bị gỡ vai trò support.");
});

test("unknown kinds and missing detail do not throw", () => {
  assert.equal(alertSummary({ kind: "something_else", detail: {} }), "");
  assert.match(alertSummary({ kind: "staff_new_ip", detail: {} }), /\?/);
});
