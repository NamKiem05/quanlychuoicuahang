import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { createAdminClient } from "@/lib/supabase/admin";
import { staffRoleLabels } from "@/lib/platform-staff-role";

/*
 * What platform admins changed, as one timeline from three logs:
 *  - platform_staff_role_audit: staff roles (read with the admin session, RLS allows platform admins);
 *  - admin_account_audit (202612040001): regular accounts (service role);
 *  - admin_store_security_audit (202611180013): stores (service role).
 * Used by Bảo mật (/admin/security) and Từ chối truy cập (/admin/monitoring/security).
 */

export type AuditKind = "role" | "account" | "store";
export type AuditTone = "good" | "warning" | "critical" | "neutral";
export type AuditEvent = { id: string; at: string; kind: AuditKind; action: string; tone: AuditTone; title: string; detail: string; actor: string; href?: string };
export type AuditLog = { events: AuditEvent[]; more: boolean; missing: AuditKind[]; failed: AuditKind[] };
export const auditKindLabels: Record<AuditKind, string> = { role: "Quyền", account: "Tài khoản", store: "Cửa hàng" };

const accountActions: Record<string, { label: string; tone: AuditTone }> = {
  created: { label: "Tạo tài khoản", tone: "good" }, profile_updated: { label: "Sửa hồ sơ", tone: "neutral" },
  suspended: { label: "Khóa tài khoản", tone: "critical" }, reactivated: { label: "Mở khóa tài khoản", tone: "warning" },
};
const storeStatuses: Record<string, string> = { draft: "Chờ duyệt", active: "Đang hoạt động", paused: "Tạm dừng", suspended: "Đã khóa" };
const storeFields: Record<string, string> = { name: "tên", slug: "đường dẫn", phone: "số điện thoại", address: "địa chỉ", description: "mô tả", status: "trạng thái" };
const roleLabel = (role: string | null) => (role ? staffRoleLabels[role] ?? role : "Không có quyền");
const missingTable = (code?: string) => code === "42P01" || code === "PGRST205";

/**
 * The latest admin changes, newest first. `offset`/`limit` page through the merged timeline; each log
 * is read up to offset + limit + 1 rows, which is enough to merge them exactly.
 */
export async function loadAdminAudit({ client, db, since, kind, offset = 0, limit = 25 }: {
  client: Awaited<ReturnType<typeof createClient>>; db: ReturnType<typeof createAdminClient>;
  since?: string; kind?: AuditKind; offset?: number; limit?: number;
}): Promise<AuditLog> {
  const take = offset + limit + 1;
  const wants = (k: AuditKind) => !kind || kind === k;
  const from = since ?? "1970-01-01T00:00:00Z";
  const [roles, accounts, stores] = await Promise.all([
    wants("role") ? client.from("platform_staff_role_audit").select("id, target_user, actor_id, old_role, new_role, occurred_at").gte("occurred_at", from).order("occurred_at", { ascending: false }).limit(take) : null,
    wants("account") ? db.from("admin_account_audit").select("id, actor_id, actor_email, target_user_id, target_email, action, occurred_at").gte("occurred_at", from).order("occurred_at", { ascending: false }).limit(take) : null,
    wants("store") ? db.from("admin_store_security_audit").select("id, actor_id, store_id, store_name, action, changed_fields, old_status, new_status, occurred_at").gte("occurred_at", from).order("occurred_at", { ascending: false }).limit(take) : null,
  ]);
  const missing: AuditKind[] = [], failed: AuditKind[] = [];
  for (const [k, result] of [["role", roles], ["account", accounts], ["store", stores]] as const) {
    if (result?.error) (missingTable(result.error.code) ? missing : failed).push(k);
  }

  // Names of the people in the role and store logs (the account log keeps e-mails).
  const ids = new Set<string>();
  for (const r of roles?.data ?? []) { ids.add(r.target_user); if (r.actor_id) ids.add(r.actor_id); }
  for (const s of stores?.data ?? []) if (s.actor_id) ids.add(s.actor_id);
  const profiles = ids.size ? await db.from("profiles").select("id, display_name").in("id", [...ids]) : { data: [] };
  const names = new Map((profiles.data ?? []).map((p) => [p.id as string, p.display_name as string]));
  const who = (id: string | null) => (id ? names.get(id) || `Tài khoản ${id.slice(0, 8)}` : "Hệ thống");

  const events: AuditEvent[] = [
    ...(roles?.data ?? []).map((r): AuditEvent => ({
      id: `role-${r.id}`, at: r.occurred_at, kind: "role", action: r.new_role ? (r.old_role ? "changed" : "granted") : "revoked", tone: r.new_role ? "warning" : "critical",
      title: r.new_role ? `${r.old_role ? "Đổi quyền" : "Cấp quyền"}: ${roleLabel(r.new_role)}` : "Thu hồi quyền quản trị",
      detail: `${who(r.target_user)}${r.old_role ? `, trước đó: ${roleLabel(r.old_role)}` : ""}`, actor: who(r.actor_id),
    })),
    ...(accounts?.data ?? []).map((a): AuditEvent => {
      const action = accountActions[a.action] ?? { label: a.action, tone: "neutral" as AuditTone };
      return { id: `account-${a.id}`, at: a.occurred_at, kind: "account", action: a.action, tone: action.tone, title: action.label, detail: a.target_email ?? `Tài khoản ${a.target_user_id.slice(0, 8)}`, actor: a.actor_email ?? who(a.actor_id), href: `/admin/accounts/${a.target_user_id}` };
    }),
    ...(stores?.data ?? []).map((s): AuditEvent => {
      const statusChange = s.old_status !== s.new_status && s.new_status ? `${storeStatuses[s.old_status ?? ""] ?? s.old_status} thành ${storeStatuses[s.new_status] ?? s.new_status}` : null;
      const fields = ((s.changed_fields as string[] | null) ?? []).filter((f) => f !== "status").map((f) => storeFields[f] ?? f);
      return {
        id: `store-${s.id}`, at: s.occurred_at, kind: "store", action: s.action, tone: s.action === "deleted" || s.new_status === "suspended" ? "critical" : "neutral",
        title: s.action === "deleted" ? `Xóa cửa hàng ${s.store_name}` : `Sửa cửa hàng ${s.store_name}`,
        detail: [statusChange, fields.length ? `đổi ${fields.join(", ")}` : null].filter(Boolean).join(", ") || "Cập nhật thông tin",
        actor: who(s.actor_id), href: s.action === "deleted" ? undefined : `/admin/stores/${s.store_id}`,
      };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return { events: events.slice(offset, offset + limit), more: events.length > offset + limit, missing, failed };
}
