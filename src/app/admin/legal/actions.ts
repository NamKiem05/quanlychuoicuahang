"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { validateLegalContent } from "@/lib/legal/content";
import { legalErrorMessage } from "@/lib/legal/documents";
import { recordAdminActivity } from "@/lib/admin/activity-log";

/*
 * Admin actions of the legal module. The editor calls them directly (not through a form post), so
 * they return a result instead of redirecting. Every rule is enforced again by the database RPCs
 * (migration 202612010004): these checks only give a clear message before the round trip.
 */

export type LegalActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);

/** An ISO timestamp from the client, or null. Rejects anything Date cannot read. */
function timestamp(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > 40 || Number.isNaN(Date.parse(value))) return undefined;
  return new Date(value).toISOString();
}

async function adminClient() {
  const supabase = await createClient();
  await requirePlatformPermission(supabase, "content.manage");
  return supabase;
}

function refresh(documentId?: string) {
  revalidatePath("/admin/legal");
  if (documentId) revalidatePath(`/admin/legal/${documentId}`);
  revalidatePath("/phap-ly", "layout");
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export async function saveLegalDraft(input: {
  documentId: string;
  title: string;
  content: unknown;
  expectedUpdatedAt: string | null;
}): Promise<LegalActionResult<{ versionId: string; updatedAt: string }>> {
  if (!isUuid(input?.documentId)) return fail("Không tìm thấy tài liệu.");
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length < 3 || title.length > 160) return fail("Tiêu đề cần từ 3 đến 160 ký tự.");
  const expected = timestamp(input.expectedUpdatedAt);
  if (expected === undefined) return fail("Bản nháp chưa hợp lệ. Hãy tải lại trang.");
  const checked = validateLegalContent(input.content);
  if (!checked.ok) return fail(checked.error);

  const supabase = await adminClient();
  // Send the original string back: it is the exact value the database returned for this draft.
  const result = await supabase.rpc("admin_save_legal_draft", {
    target_document: input.documentId,
    draft_title: title,
    draft_content: checked.content,
    expected_updated_at: expected === null ? null : input.expectedUpdatedAt,
  });
  const row = (result.data as { version_id: string; updated_at: string }[] | null)?.[0];
  if (result.error || !row) return fail(legalErrorMessage(result.error));
  refresh(input.documentId);
  return { ok: true, versionId: row.version_id, updatedAt: row.updated_at };
}

export async function discardLegalDraft(input: { documentId: string; expectedUpdatedAt: string }): Promise<LegalActionResult> {
  if (!isUuid(input?.documentId) || !timestamp(input.expectedUpdatedAt)) return fail("Bản nháp chưa hợp lệ. Hãy tải lại trang.");
  const supabase = await adminClient();
  const result = await supabase.rpc("admin_discard_legal_draft", {
    target_document: input.documentId,
    expected_updated_at: input.expectedUpdatedAt,
  });
  if (result.error) return fail(legalErrorMessage(result.error));
  await recordAdminActivity(supabase, "legal.discard_draft", { type: "legal", id: input.documentId });
  refresh(input.documentId);
  return { ok: true };
}

export async function restoreLegalVersion(input: { documentId: string; versionId: string }): Promise<LegalActionResult<{ versionId: string; updatedAt: string }>> {
  if (!isUuid(input?.documentId) || !isUuid(input.versionId)) return fail("Không tìm thấy phiên bản.");
  const supabase = await adminClient();
  const result = await supabase.rpc("admin_restore_legal_version", { source_version: input.versionId });
  const row = (result.data as { version_id: string; updated_at: string }[] | null)?.[0];
  if (result.error || !row) return fail(legalErrorMessage(result.error));
  await recordAdminActivity(supabase, "legal.restore", { type: "legal", id: input.documentId }, { version: input.versionId });
  refresh(input.documentId);
  return { ok: true, versionId: row.version_id, updatedAt: row.updated_at };
}

export async function publishLegalDraft(input: {
  documentId: string;
  expectedUpdatedAt: string;
  level: "minor" | "major";
  summary: string;
  reacceptance: boolean;
  effectiveAt: string | null;
  notify: boolean;
}): Promise<LegalActionResult<{ versionId: string; versionNumber: number; effectiveAt: string; notifyError: string | null }>> {
  if (!isUuid(input?.documentId) || !timestamp(input.expectedUpdatedAt)) return fail("Bản nháp chưa hợp lệ. Hãy tải lại trang.");
  if (input.level !== "minor" && input.level !== "major") return fail("Hãy chọn mức độ thay đổi.");
  const summary = typeof input.summary === "string" ? input.summary.trim() : "";
  if (summary.length > 2000) return fail("Ghi chú thay đổi tối đa 2000 ký tự.");
  if (input.level === "major" && summary.length < 10) return fail("Thay đổi quan trọng cần ghi chú thay đổi ít nhất 10 ký tự.");
  const reacceptance = input.reacceptance === true;
  if (reacceptance && input.level !== "major") return fail("Chỉ thay đổi quan trọng mới được yêu cầu người dùng chấp thuận lại.");
  const effectiveAt = timestamp(input.effectiveAt);
  if (effectiveAt === undefined) return fail("Ngày có hiệu lực chưa hợp lệ.");

  const supabase = await adminClient();
  const result = await supabase.rpc("admin_publish_legal_draft", {
    target_document: input.documentId,
    expected_updated_at: input.expectedUpdatedAt,
    level: input.level,
    summary,
    reacceptance,
    starts_at: effectiveAt,
  });
  const row = (result.data as { version_id: string; version_number: number; effective_at: string }[] | null)?.[0];
  if (result.error || !row) return fail(legalErrorMessage(result.error));

  // The version is published whatever happens next; a failed notice can be sent again from history.
  let notifyError: string | null = null;
  if (input.notify === true) {
    const notice = await supabase.rpc("admin_notify_legal_version", { target_version: row.version_id });
    if (notice.error) notifyError = legalErrorMessage(notice.error);
    else revalidatePath("/dashboard/notifications");
  }
  await recordAdminActivity(supabase, "legal.publish", { type: "legal", id: input.documentId }, { version_number: row.version_number, level: input.level, reacceptance, notified: input.notify === true && !notifyError, summary });
  refresh(input.documentId);
  return { ok: true, versionId: row.version_id, versionNumber: row.version_number, effectiveAt: row.effective_at, notifyError };
}

export async function notifyLegalVersion(input: { documentId: string; versionId: string }): Promise<LegalActionResult> {
  if (!isUuid(input?.documentId) || !isUuid(input.versionId)) return fail("Không tìm thấy phiên bản.");
  const supabase = await adminClient();
  const result = await supabase.rpc("admin_notify_legal_version", { target_version: input.versionId });
  if (result.error) return fail(legalErrorMessage(result.error));
  await recordAdminActivity(supabase, "legal.notify", { type: "legal", id: input.documentId }, { version: input.versionId });
  refresh(input.documentId);
  revalidatePath("/dashboard/notifications");
  return { ok: true };
}

export async function updateLegalDocument(input: {
  documentId: string;
  title: string;
  description: string;
  requiresAcceptance: boolean;
  status: "active" | "archived";
}): Promise<LegalActionResult> {
  if (!isUuid(input?.documentId)) return fail("Không tìm thấy tài liệu.");
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (title.length < 3 || title.length > 160) return fail("Tiêu đề cần từ 3 đến 160 ký tự.");
  if (description.length > 500) return fail("Mô tả tối đa 500 ký tự.");
  if (input.status !== "active" && input.status !== "archived") return fail("Trạng thái không hợp lệ.");
  const supabase = await adminClient();
  const result = await supabase.rpc("admin_update_legal_document", {
    target_document: input.documentId,
    new_title: title,
    new_description: description,
    new_requires_acceptance: input.requiresAcceptance === true,
    new_status: input.status,
  });
  if (result.error) return fail(legalErrorMessage(result.error));
  await recordAdminActivity(supabase, "legal.update", { type: "legal", id: input.documentId, label: title }, { status: input.status, requires_acceptance: input.requiresAcceptance === true });
  refresh(input.documentId);
  return { ok: true };
}
