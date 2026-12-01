import type { createClient } from "@/lib/supabase/server";
import { legalDocumentTypes, type LegalDocumentType, type LegalVersionState } from "./documents";

/** Admin URLs use the document type: /admin/legal/terms-of-service, /admin/legal/privacy-policy, … */
export const legalAdminBase = "/admin/legal";

export function legalAdminSlug(type: LegalDocumentType) {
  return type.replace(/_/g, "-");
}

export function legalTypeFromSlug(slug: string): LegalDocumentType | null {
  const type = slug.replace(/-/g, "_");
  return (legalDocumentTypes as readonly string[]).includes(type) ? (type as LegalDocumentType) : null;
}

export const legalAdminPath = (type: LegalDocumentType, rest = "") => `${legalAdminBase}/${legalAdminSlug(type)}${rest}`;

export const legalVersionStateLabels: Record<LegalVersionState, string> = {
  draft: "Bản nháp",
  scheduled: "Đã lên lịch",
  current: "Đang hiệu lực",
  superseded: "Đã thay thế",
};

export const legalEventLabels: Record<string, string> = {
  draft_created: "Tạo bản nháp",
  draft_discarded: "Hủy bản nháp",
  draft_restored: "Khôi phục thành bản nháp",
  published: "Xuất bản",
  notified: "Gửi thông báo",
  document_updated: "Cập nhật thông tin tài liệu",
  document_archived: "Lưu trữ tài liệu",
  document_reactivated: "Kích hoạt lại tài liệu",
};

const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const dateOnly = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

export function legalDateTime(value: string | null | undefined) {
  return value ? dateTime.format(new Date(value)) : "—";
}

export function legalDate(value: string | null | undefined) {
  return value ? dateOnly.format(new Date(value)) : "—";
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** Email or display name of the admins who wrote, published or acted on legal documents. */
export async function legalActorNames(supabase: Client, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))].slice(0, 200);
  const names = new Map<string, string>();
  if (!unique.length) return names;
  const result = await supabase.rpc("admin_legal_actor_names", { requested_users: unique });
  for (const row of (result.data ?? []) as { user_id: string; email: string; display_name: string }[]) {
    names.set(row.user_id, row.display_name ? `${row.display_name} (${row.email})` : row.email);
  }
  return names;
}
