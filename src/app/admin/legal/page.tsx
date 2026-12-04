import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { featureEnabled } from "@/lib/mvp-features";
import { legalAdminBase, legalAdminPath, legalDate, legalDateTime } from "@/lib/legal/admin";
import { getLegalAcceptanceSummary, legalDocumentTypeLabels, legalDocumentTypes, listAdminLegalDocuments, type AdminLegalDocument } from "@/lib/legal/documents";
import LegalAdminHeader from "./legal-admin-header";
import "./legal-admin.css";

export const metadata = { title: "Pháp lý & chính sách | Quản trị" };

type SearchParams = { type?: string; state?: string; updated?: string };
const stateFilters = [
  ["", "Tất cả trạng thái"], ["published", "Đang hiệu lực"], ["unpublished", "Chưa xuất bản"], ["draft", "Có bản nháp"],
  ["scheduled", "Có bản lên lịch"], ["archived", "Đã lưu trữ"],
] as const;
const updatedFilters = [["", "Mọi thời điểm"], ["7", "7 ngày qua"], ["30", "30 ngày qua"], ["90", "90 ngày qua"]] as const;

function lastChange(document: AdminLegalDocument) {
  return [document.updated_at, document.draft?.updated_at, document.current?.published_at, ...document.scheduled.map((version) => version.published_at)]
    .filter((value): value is string => Boolean(value))
    .sort().at(-1) ?? document.updated_at;
}

function matchesState(document: AdminLegalDocument, state: string) {
  switch (state) {
    case "published": return document.status === "active" && Boolean(document.current);
    case "unpublished": return document.status === "active" && !document.current;
    case "draft": return Boolean(document.draft);
    case "scheduled": return document.scheduled.length > 0;
    case "archived": return document.status === "archived";
    default: return true;
  }
}

/** Documents matching the filters; "updated" keeps those changed in the last N days. */
function filterDocuments(documents: AdminLegalDocument[], type: string, state: string, updatedDays: string) {
  const since = updatedDays ? Date.now() - Number(updatedDays) * 86_400_000 : 0;
  return documents.filter((document) => (!type || document.document_type === type)
    && matchesState(document, state) && (!since || Date.parse(lastChange(document)) >= since));
}

export default async function LegalOverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const [documents, summary] = await Promise.all([listAdminLegalDocuments(supabase), getLegalAcceptanceSummary(supabase)]);

  if (documents.error || !documents.data) {
    return (
      <main className="admin-content la-page">
        <LegalAdminHeader title="Pháp lý & chính sách" current="overview" />
        <div className="la-state is-error" role="alert">
          <b>Chưa tải được tài liệu pháp lý.</b>
          <p>Kiểm tra migration 202612010004_legal_documents.sql và 202612010005_legal_notifications_reports_drafts.sql đã được chạy.</p>
        </div>
      </main>
    );
  }

  const all = documents.data;
  const typeFilter = legalDocumentTypes.find((type) => type === query.type) ?? "";
  const stateFilter = stateFilters.find(([key]) => key === query.state)?.[0] ?? "";
  const updatedDays = updatedFilters.find(([key]) => key === query.updated)?.[0] ?? "";
  const rows = filterDocuments(all, typeFilter, stateFilter, updatedDays);
  const summaryByDocument = new Map((summary.data ?? []).map((row) => [row.document_id, row]));
  const pendingUsers = (summary.data ?? []).reduce((total, row) => total + Math.max(0, row.subject_count - row.accepted_count), 0);
  const latest = all.map(lastChange).sort().at(-1);
  const metrics = [
    { label: "Tổng tài liệu", value: all.length, note: `${all.filter((document) => document.status === "active").length} đang dùng` },
    { label: "Đã xuất bản", value: all.filter((document) => document.status === "active" && document.current).length, note: "có phiên bản đang hiệu lực" },
    { label: "Bản nháp", value: all.filter((document) => document.draft).length, note: "đang soạn" },
    { label: "Lên lịch", value: all.reduce((total, document) => total + document.scheduled.length, 0), note: "phiên bản chờ hiệu lực" },
    { label: "Đã lưu trữ", value: all.filter((document) => document.status === "archived").length, note: "không còn hiệu lực" },
    { label: "Chưa chấp thuận", value: summary.error ? "—" : pendingUsers, note: "lượt người dùng cần đồng ý", tone: pendingUsers > 0 ? "warning" : undefined },
  ];
  const filterHref = (change: Partial<SearchParams>) => {
    const params = new URLSearchParams();
    const next = { type: typeFilter, state: stateFilter, updated: updatedDays, ...change };
    for (const [key, value] of Object.entries(next)) if (value) params.set(key, value);
    const text = params.toString();
    return text ? `${legalAdminBase}?${text}` : legalAdminBase;
  };

  return (
    <main className="admin-content la-page">
      <LegalAdminHeader
        title="Pháp lý & chính sách"
        description={<>Soạn, xuất bản và theo dõi chấp thuận các văn bản pháp lý của nền tảng. Cập nhật gần nhất: {legalDateTime(latest)}.</>}
        current="overview"
      />

      <dl className="la-metrics">
        {metrics.map((metric) => (
          <div key={metric.label} className="la-metric" data-tone={metric.tone}>
            <dt>{metric.label}</dt>
            <dd>{typeof metric.value === "number" ? metric.value.toLocaleString("vi-VN") : metric.value}</dd>
            <small>{metric.note}</small>
          </div>
        ))}
      </dl>
      {summary.error && <p className="la-state is-warning" role="status">Chưa tải được thống kê chấp thuận. Kiểm tra migration 202612010005.</p>}

      <section className="la-panel">
        <header className="la-panel-header">
          <h2>Tài liệu</h2>
          <form className="la-filters" action={legalAdminBase}>
            <select name="type" defaultValue={typeFilter} aria-label="Loại tài liệu">
              <option value="">Tất cả loại tài liệu</option>
              {legalDocumentTypes.map((type) => <option key={type} value={type}>{legalDocumentTypeLabels[type]}</option>)}
            </select>
            <select name="state" defaultValue={stateFilter} aria-label="Trạng thái">
              {stateFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select name="updated" defaultValue={updatedDays} aria-label="Thời gian cập nhật">
              {updatedFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button type="submit" className="la-button">Lọc</button>
            {(typeFilter || stateFilter || updatedDays) && <Link className="la-link" href={filterHref({ type: "", state: "", updated: "" })}>Xóa bộ lọc</Link>}
          </form>
        </header>

        {rows.length === 0 ? (
          <div className="la-empty"><p>Không có tài liệu nào khớp bộ lọc.</p></div>
        ) : (
          <div className="la-table-wrap">
            <table className="la-table">
              <thead>
                <tr><th scope="col">Tài liệu</th><th scope="col">Trạng thái</th><th scope="col">Phiên bản hiện hành</th><th scope="col">Chấp thuận</th><th scope="col">Cập nhật</th><th scope="col"><span className="la-visually-hidden">Thao tác</span></th></tr>
              </thead>
              <tbody>
                {rows.map((document) => {
                  const accepted = summaryByDocument.get(document.id);
                  const hiddenTheme = document.document_type === "theme_license" && !featureEnabled("themeStudio");
                  return (
                    <tr key={document.id}>
                      <td>
                        <Link className="la-row-title" href={legalAdminPath(document.document_type)}>{document.title}</Link>
                        <small>{legalDocumentTypeLabels[document.document_type]}{document.requires_acceptance ? " · Bắt buộc chấp thuận" : ""}{hiddenTheme ? " · Ẩn ở trang công khai (Theme Studio đang tắt)" : ""}</small>
                      </td>
                      <td>
                        <div className="la-chips">
                          {document.status === "archived" ? <span className="la-chip is-muted">Đã lưu trữ</span>
                            : document.current ? <span className="la-chip is-current">Đang hiệu lực</span>
                              : <span className="la-chip is-muted">Chưa xuất bản</span>}
                          {document.draft && <span className="la-chip is-draft">Bản nháp</span>}
                          {document.scheduled.length > 0 && <span className="la-chip is-scheduled">Lên lịch {legalDate(document.scheduled[0].effective_at)}</span>}
                        </div>
                      </td>
                      <td>{document.current ? <>Phiên bản {document.current.version_number}<small>Hiệu lực từ {legalDate(document.current.effective_at)}</small></> : <span className="la-muted">—</span>}</td>
                      <td>
                        {accepted ? (
                          <div className="la-progress" title={`${accepted.accepted_count}/${accepted.subject_count} người dùng đã đồng ý`}>
                            <span style={{ width: `${accepted.subject_count ? Math.round((accepted.accepted_count / accepted.subject_count) * 100) : 100}%` }} />
                            <small>{accepted.accepted_count}/{accepted.subject_count} đã đồng ý{accepted.declined_count ? ` · ${accepted.declined_count} từ chối` : ""}</small>
                          </div>
                        ) : <span className="la-muted">{document.requires_acceptance ? "Chưa có phiên bản hiệu lực" : "Không yêu cầu"}</span>}
                      </td>
                      <td>{legalDateTime(lastChange(document))}</td>
                      <td className="la-row-actions">
                        <Link className="la-button is-small" href={legalAdminPath(document.document_type)}>Mở</Link>
                        {document.status === "active" && <Link className="la-button is-small is-primary" href={legalAdminPath(document.document_type, "/soan-thao")}>{document.draft ? "Soạn tiếp" : "Soạn thảo"}</Link>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="la-panel la-notes">
        <h2>Thông báo và chấp thuận</h2>
        <ul>
          <li>Khi xuất bản, bạn chọn có gửi <b>thông báo trong trang quản lý</b> tới tất cả cửa hàng hay không. Thông báo cũng gửi được sau, từ lịch sử phiên bản (ví dụ trước ngày có hiệu lực).</li>
          <li>Thông báo trong ứng dụng có thể bị tắt chung tại <Link className="la-link" href="/admin/settings/notifications">Cài đặt thông báo</Link>; khi tắt, việc gửi thông báo pháp lý sẽ báo lỗi.</li>
          <li>Thay đổi <b>quan trọng</b> có thể yêu cầu người dùng chấp thuận lại. Thay đổi nhỏ không bao giờ yêu cầu chấp thuận lại.</li>
          <li>Gửi email hàng loạt chưa được hỗ trợ trong đợt này.</li>
        </ul>
      </section>
    </main>
  );
}
