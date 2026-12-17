import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { createClient } from "@/lib/supabase/server";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { featureEnabled } from "@/lib/mvp-features";
import { validateLegalContent, type LegalContent } from "./content";

/*
 * Reads for the legal module (migrations 202612010004 and 202612010005). Admin reads go through RLS
 * (platform admins only); public reads use the anonymous client and the legal_public_* functions,
 * which only return versions already in effect.
 */

type Client = Awaited<ReturnType<typeof createClient>>;

export const legalDocumentTypes = ["terms_of_service", "privacy_policy", "payment_policy", "cookie_policy", "theme_license", "operating_rules", "dispute_resolution"] as const;
export type LegalDocumentType = (typeof legalDocumentTypes)[number];

export const legalDocumentTypeLabels: Record<LegalDocumentType, string> = {
  terms_of_service: "Điều khoản dịch vụ",
  privacy_policy: "Chính sách bảo mật",
  payment_policy: "Chính sách thanh toán",
  cookie_policy: "Chính sách cookie",
  theme_license: "Giấy phép giao diện",
  operating_rules: "Quy chế hoạt động",
  dispute_resolution: "Chính sách giải quyết tranh chấp",
};

/** Public slugs (/phap-ly/<slug>), fixed by migrations 202612010004 and 202612170009; there is no way to change them. */
export const legalPublicSlugs: Record<LegalDocumentType, string> = {
  terms_of_service: "dieu-khoan-dich-vu",
  privacy_policy: "chinh-sach-bao-mat",
  payment_policy: "chinh-sach-thanh-toan",
  cookie_policy: "chinh-sach-cookie",
  theme_license: "giay-phep-giao-dien",
  operating_rules: "quy-che-hoat-dong",
  dispute_resolution: "chinh-sach-giai-quyet-tranh-chap",
};

export function legalTypeForPublicSlug(slug: string): LegalDocumentType | null {
  return legalDocumentTypes.find((type) => legalPublicSlugs[type] === slug) ?? null;
}

/** The theme licence only matters while merchants can buy themes (Theme Studio is off in the MVP). */
export function legalTypeIsPublic(type: LegalDocumentType) {
  return type !== "theme_license" || featureEnabled("themeStudio");
}

/** The sentence a person agrees to, stored with every acceptance. Shown verbatim next to the button. */
export const legalAcceptanceStatement = "Tôi đã đọc và đồng ý với các văn bản trên.";
/** The page that shows pending documents and the buttons; stored as the acceptance source. */
export const legalAcceptancePath = "/chap-thuan";
export type LegalDocumentRow = {
  id: string;
  document_type: LegalDocumentType;
  slug: string;
  title: string;
  description: string;
  requires_acceptance: boolean;
  sort_order: number;
  status: "active" | "archived";
  updated_at: string;
};

export type LegalVersionRow = {
  id: string;
  document_id: string;
  status: "draft" | "published";
  version_number: number | null;
  title: string;
  change_level: "minor" | "major" | null;
  change_summary: string;
  requires_reacceptance: boolean;
  effective_at: string | null;
  published_at: string | null;
  published_by: string | null;
  restored_from_version_id: string | null;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};

/** Derived, never stored: a published version is scheduled, current or superseded depending on the clock. */
export type LegalVersionState = "draft" | "scheduled" | "current" | "superseded";

export type LegalEventRow = {
  id: number;
  document_id: string;
  version_id: string | null;
  action: string;
  actor_id: string;
  detail: Record<string, unknown>;
  created_at: string;
};

export type AdminLegalDocument = LegalDocumentRow & {
  draft: LegalVersionRow | null;
  current: LegalVersionRow | null;
  scheduled: LegalVersionRow[];
  publishedCount: number;
};

const documentColumns = "id, document_type, slug, title, description, requires_acceptance, sort_order, status, updated_at";
const versionColumns = "id, document_id, status, version_number, title, change_level, change_summary, requires_reacceptance, effective_at, published_at, published_by, restored_from_version_id, created_by, created_at, updated_by, updated_at";

/** Same rule as public.legal_current_version_id: latest published version already in effect. */
export function currentLegalVersion<T extends Pick<LegalVersionRow, "status" | "effective_at" | "version_number">>(versions: T[], now = Date.now()) {
  return versions
    .filter((version) => version.status === "published" && version.effective_at && Date.parse(version.effective_at) <= now)
    .sort((a, b) => Date.parse(b.effective_at!) - Date.parse(a.effective_at!) || (b.version_number ?? 0) - (a.version_number ?? 0))[0] ?? null;
}

export function legalVersionState(version: LegalVersionRow, current: LegalVersionRow | null, now = Date.now()): LegalVersionState {
  if (version.status === "draft") return "draft";
  if (version.effective_at && Date.parse(version.effective_at) > now) return "scheduled";
  return current?.id === version.id ? "current" : "superseded";
}

export async function listAdminLegalDocuments(supabase: Client) {
  const [documents, versions] = await Promise.all([
    supabase.from("legal_documents").select(documentColumns).eq("scope", "platform").order("sort_order"),
    supabase.from("legal_document_versions").select(versionColumns),
  ]);
  if (documents.error || versions.error) return { data: null, error: documents.error ?? versions.error };
  const rows = (versions.data ?? []) as LegalVersionRow[];
  const now = Date.now();
  const data: AdminLegalDocument[] = ((documents.data ?? []) as LegalDocumentRow[]).map((document) => {
    const own = rows.filter((version) => version.document_id === document.id);
    return {
      ...document,
      draft: own.find((version) => version.status === "draft") ?? null,
      current: currentLegalVersion(own, now),
      scheduled: own.filter((version) => version.status === "published" && Date.parse(version.effective_at!) > now)
        .sort((a, b) => Date.parse(a.effective_at!) - Date.parse(b.effective_at!)),
      publishedCount: own.filter((version) => version.status === "published").length,
    };
  });
  return { data, error: null };
}

/** A platform document by type, with all its versions (no content) and the latest 50 events. */
export async function getAdminLegalDocument(supabase: Client, type: LegalDocumentType) {
  const document = await supabase.from("legal_documents").select(documentColumns).eq("scope", "platform").eq("document_type", type).maybeSingle();
  if (document.error || !document.data) return { data: null, error: document.error };
  const documentId = (document.data as LegalDocumentRow).id;
  const [versions, events] = await Promise.all([
    supabase.from("legal_document_versions").select(versionColumns).eq("document_id", documentId)
      .order("version_number", { ascending: false, nullsFirst: true }),
    supabase.from("legal_document_events").select("id, document_id, version_id, action, actor_id, detail, created_at")
      .eq("document_id", documentId).order("created_at", { ascending: false }).limit(50),
  ]);
  const error = versions.error ?? events.error;
  if (error) return { data: null, error };
  const rows = (versions.data ?? []) as LegalVersionRow[];
  const current = currentLegalVersion(rows);
  return {
    data: {
      document: document.data as LegalDocumentRow,
      versions: rows.map((version) => ({ ...version, state: legalVersionState(version, current) })),
      current,
      draft: rows.find((version) => version.status === "draft") ?? null,
      events: (events.data ?? []) as LegalEventRow[],
    },
    error: null,
  };
}

/** One version with its content. Content is re-validated so the editor and preview never get a malformed tree. */
export async function getAdminLegalVersion(supabase: Client, versionId: string) {
  const result = await supabase.from("legal_document_versions").select(`${versionColumns}, content`).eq("id", versionId).maybeSingle();
  if (result.error || !result.data) return { data: null, error: result.error };
  const { content, ...version } = result.data as LegalVersionRow & { content: unknown };
  const checked = validateLegalContent(content);
  return {
    data: { version: version as LegalVersionRow, content: checked.ok ? checked.content : null, contentError: checked.ok ? null : checked.error },
    error: null,
  };
}

export type LegalAcceptanceSummaryRow = {
  document_id: string;
  version_id: string;
  version_number: number;
  required_version_number: number;
  subject_count: number;
  accepted_count: number;
  declined_count: number;
};

export async function getLegalAcceptanceSummary(supabase: Client) {
  const result = await supabase.rpc("admin_legal_acceptance_summary");
  return { data: (result.data ?? null) as LegalAcceptanceSummaryRow[] | null, error: result.error };
}

export type LegalAcceptanceRow = {
  id: string;
  user_id: string;
  email: string;
  document_id: string;
  document_title: string;
  version_number: number;
  decision: "accepted" | "declined";
  method: "signup_form" | "acceptance_page";
  source: string;
  session_id: string | null;
  evidence: Record<string, unknown>;
  created_at: string;
  total_count: number;
};

export type LegalAcceptanceFilters = {
  documentId?: string | null;
  decision?: "accepted" | "declined" | null;
  email?: string | null;
  from?: string | null;
  to?: string | null;
  pageSize?: number;
  offset?: number;
};

export async function listLegalAcceptances(supabase: Client, filters: LegalAcceptanceFilters = {}) {
  const result = await supabase.rpc("admin_legal_acceptances", {
    filter_document: filters.documentId ?? null,
    filter_decision: filters.decision ?? null,
    filter_email: filters.email ?? null,
    filter_from: filters.from ?? null,
    filter_to: filters.to ?? null,
    page_size: filters.pageSize ?? 50,
    page_offset: filters.offset ?? 0,
  });
  const rows = (result.data ?? []) as LegalAcceptanceRow[];
  return { data: result.error ? null : rows, total: rows[0]?.total_count ?? 0, error: result.error };
}

export type PendingLegalVersion = {
  document_id: string;
  document_type: LegalDocumentType;
  slug: string;
  title: string;
  version_id: string;
  version_number: number;
  effective_at: string;
  change_level: "minor" | "major";
  change_summary: string;
};

/** Documents the signed-in user still has to accept (empty when nothing requires acceptance). */
export async function getMyPendingLegalVersions(supabase: Client) {
  const result = await supabase.rpc("my_pending_legal_versions");
  return { data: (result.data ?? null) as PendingLegalVersion[] | null, error: result.error };
}

// Public pages: anonymous client, so a signed-in visitor's session state never affects them.

function anonymousClient() {
  const { url, publishableKey } = getSupabaseEnv();
  return createSupabaseClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type PublicLegalDocumentSummary = {
  document_type: LegalDocumentType;
  slug: string;
  title: string;
  description: string;
  version_number: number;
  effective_at: string;
  upcoming_effective_at: string | null;
};

export async function listPublicLegalDocuments() {
  const result = await anonymousClient().rpc("legal_public_documents");
  return { data: (result.data ?? null) as PublicLegalDocumentSummary[] | null, error: result.error };
}

export type PublicLegalDocument = {
  document_type: LegalDocumentType;
  slug: string;
  title: string;
  version_id: string;
  version_number: number;
  content: LegalContent;
  change_summary: string;
  effective_at: string;
  published_at: string;
  current_version_number: number;
  upcoming_effective_at: string | null;
};

/** The version in effect (or an older published one when `version` is given); null when none is public. */
export async function getPublicLegalDocument(slug: string, version?: number) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return { data: null, error: null };
  if (version !== undefined && (!Number.isSafeInteger(version) || version < 1)) return { data: null, error: null };
  const result = await anonymousClient().rpc("legal_public_document", { requested_slug: slug, requested_version: version ?? null });
  if (result.error) return { data: null, error: result.error };
  const row = (result.data as (Omit<PublicLegalDocument, "content"> & { content: unknown })[] | null)?.[0];
  if (!row) return { data: null, error: null };
  const checked = validateLegalContent(row.content);
  if (!checked.ok) return { data: null, error: new Error(checked.error) };
  return { data: { ...row, content: checked.content } as PublicLegalDocument, error: null };
}

export type PublicLegalVersionSummary = {
  version_number: number;
  effective_at: string;
  published_at: string;
  change_level: "minor" | "major";
  change_summary: string;
};

/** Published versions already in effect, newest first (for the "Các phiên bản" list). */
export async function listPublicLegalVersions(slug: string) {
  const result = await anonymousClient().rpc("legal_public_versions", { requested_slug: slug });
  return { data: (result.data ?? null) as PublicLegalVersionSummary[] | null, error: result.error };
}

/** Vietnamese message for an error raised by the legal RPCs (the exception text is the code). */
export function legalErrorMessage(error: { message?: string; code?: string } | null | undefined) {
  const messages: Record<string, string> = {
    legal_admin_required: "Bạn cần đăng nhập bằng tài khoản quản trị còn hiệu lực.",
    legal_session_required: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
    legal_document_not_found: "Không tìm thấy tài liệu.",
    legal_document_archived: "Tài liệu đang được lưu trữ. Hãy kích hoạt lại trước khi chỉnh sửa.",
    legal_invalid_title: "Tiêu đề cần từ 3 đến 160 ký tự.",
    legal_invalid_description: "Mô tả tối đa 500 ký tự.",
    legal_invalid_document: "Thông tin tài liệu chưa hợp lệ.",
    legal_invalid_content: "Nội dung chưa hợp lệ.",
    legal_draft_conflict: "Bản nháp vừa được thay đổi ở nơi khác. Hãy tải lại trang để xem bản mới nhất.",
    legal_no_draft: "Không có bản nháp để thực hiện thao tác này.",
    legal_draft_exists: "Tài liệu đang có bản nháp. Hãy xuất bản hoặc hủy bản nháp đó trước.",
    legal_empty_content: "Văn bản cần ít nhất một mục trước khi xuất bản.",
    legal_invalid_change_level: "Hãy chọn mức độ thay đổi.",
    legal_reacceptance_requires_major: "Chỉ thay đổi quan trọng mới được yêu cầu người dùng chấp thuận lại.",
    legal_change_summary_required: "Thay đổi quan trọng cần ghi chú thay đổi ít nhất 10 ký tự.",
    legal_change_summary_too_long: "Ghi chú thay đổi tối đa 2000 ký tự.",
    legal_effective_in_past: "Ngày có hiệu lực không được ở trong quá khứ.",
    legal_effective_too_far: "Ngày có hiệu lực tối đa 1 năm kể từ hôm nay.",
    legal_effective_before_previous: "Ngày có hiệu lực phải sau ngày có hiệu lực của phiên bản trước.",
    legal_version_not_found: "Không tìm thấy phiên bản.",
    legal_version_not_current: "Văn bản vừa có phiên bản mới. Hãy tải lại trang và đọc phiên bản hiện hành.",
    legal_version_immutable: "Phiên bản đã xuất bản không thể chỉnh sửa.",
    legal_already_notified: "Đã gửi thông báo cho phiên bản này.",
    legal_invalid_decision: "Lựa chọn không hợp lệ.",
    legal_invalid_versions: "Danh sách văn bản không hợp lệ.",
    legal_invalid_source: "Nguồn ghi nhận không hợp lệ.",
    legal_invalid_page: "Trang dữ liệu không hợp lệ.",
    platform_notification_disabled: "Thông báo trong ứng dụng đang tắt trong Cài đặt thông báo.",
    notification_length_exceeded: "Thông báo vượt quá độ dài cho phép.",
  };
  const code = error?.message ?? "";
  return messages[code] ?? (error?.code === "PT401" ? messages.legal_session_required : "Chưa thực hiện được thao tác. Hãy thử lại.");
}
