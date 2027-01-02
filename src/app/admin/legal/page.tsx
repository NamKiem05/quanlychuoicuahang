import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { featureEnabled } from "@/lib/mvp-features";
import { legalAdminBase, legalAdminPath, legalDate, legalDateTime } from "@/lib/legal/admin";
import { getLegalAcceptanceSummary, legalDocumentTypeLabels, legalDocumentTypes, listAdminLegalDocuments, type AdminLegalDocument } from "@/lib/legal/documents";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import LegalAdminHeader from "./legal-admin-header";
import "../admin-list.css";
import "./legal-admin.css";

export const metadata = { title: "Pháp lý và chính sách | Quản trị" };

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
      <main className="admin-content ui-page">
        <LegalAdminHeader title="Pháp lý và chính sách" active={legalAdminBase} />
        <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được tài liệu pháp lý. Kiểm tra migration 202612010004_legal_documents.sql và 202612010005_legal_notifications_reports_drafts.sql đã được chạy.</p>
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
  const count = (matches: (document: AdminLegalDocument) => boolean) => all.filter(matches).length;
  const scheduled = all.reduce((total, document) => total + document.scheduled.length, 0);
  const filtered = Boolean(typeFilter || stateFilter || updatedDays);

  return (
    <main className="admin-content ui-page">
      <LegalAdminHeader
        title="Pháp lý và chính sách"
        description={<>Soạn, xuất bản và theo dõi chấp thuận các văn bản pháp lý của nền tảng. Cập nhật gần nhất: {legalDateTime(latest)}.</>}
        active={legalAdminBase}
      />

      <section className="ui-stats" aria-label="Tình trạng tài liệu">
        <StatCard label="Tài liệu đang dùng" value={count((document) => document.status === "active")} note={`${count((document) => document.status === "archived")} đã lưu trữ`} />
        <StatCard label="Đã xuất bản" value={count((document) => document.status === "active" && Boolean(document.current))} note="Có phiên bản đang hiệu lực" />
        <StatCard label="Bản nháp" value={count((document) => Boolean(document.draft))} note={scheduled ? `${scheduled} phiên bản chờ hiệu lực` : "Không có phiên bản chờ hiệu lực"} />
        <StatCard label="Lượt chưa chấp thuận" value={summary.error ? "—" : pendingUsers.toLocaleString("vi-VN")} tone={pendingUsers > 0 ? "warning" : undefined} note="Người dùng còn phải đồng ý" />
      </section>
      {summary.error && <p className="ui-alert ui-alert-warning" role="status">Chưa tải được thống kê chấp thuận. Kiểm tra migration 202612010005.</p>}

      <section className="ui-card" aria-label="Tài liệu">
        <form className="al-tools al-tools-first" action={legalAdminBase}>
          <label className="ui-field">Loại tài liệu
            <select className="ui-select" name="type" defaultValue={typeFilter}>
              <option value="">Tất cả loại tài liệu</option>
              {legalDocumentTypes.map((type) => <option key={type} value={type}>{legalDocumentTypeLabels[type]}</option>)}
            </select>
          </label>
          <label className="ui-field">Trạng thái
            <select className="ui-select" name="state" defaultValue={stateFilter}>
              {stateFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="ui-field">Cập nhật
            <select className="ui-select" name="updated" defaultValue={updatedDays}>
              {updatedFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <button type="submit" className="ui-btn">Lọc</button>
          {filtered && <Link className="ui-link" href={legalAdminBase}>Xóa bộ lọc</Link>}
        </form>

        {rows.length === 0 ? (
          <div className="ui-empty"><b>Không có tài liệu nào khớp bộ lọc</b></div>
        ) : (
          <div className="ui-table-wrap al-wrap">
            <table className="ui-table">
              <thead>
                <tr><th scope="col">Tài liệu</th><th scope="col">Trạng thái</th><th scope="col">Phiên bản hiện hành</th><th scope="col">Chấp thuận</th><th scope="col">Cập nhật</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr>
              </thead>
              <tbody>
                {rows.map((document) => {
                  const accepted = summaryByDocument.get(document.id);
                  const hiddenTheme = document.document_type === "theme_license" && !featureEnabled("themeStudio");
                  return (
                    <tr key={document.id}>
                      <td>
                        <Link href={legalAdminPath(document.document_type)}><b>{document.title}</b></Link>
                        {document.title !== legalDocumentTypeLabels[document.document_type] && <small>{legalDocumentTypeLabels[document.document_type]}</small>}
                        {document.requires_acceptance && <small>Bắt buộc chấp thuận</small>}
                        {hiddenTheme && <small>Ẩn ở trang công khai (Theme Studio đang tắt)</small>}
                      </td>
                      <td>
                        <div className="al-badges">
                          {document.status === "archived" ? <span className="ui-badge">Đã lưu trữ</span>
                            : document.current ? <span className="ui-badge ui-badge-success">Đang hiệu lực</span>
                              : <span className="ui-badge">Chưa xuất bản</span>}
                          {document.draft && <span className="ui-badge ui-badge-warning">Bản nháp</span>}
                          {document.scheduled.length > 0 && <span className="ui-badge ui-badge-info">Lên lịch {legalDate(document.scheduled[0].effective_at)}</span>}
                        </div>
                      </td>
                      <td>{document.current ? <>Phiên bản {document.current.version_number}<small>Từ {legalDate(document.current.effective_at)}</small></> : <span className="al-muted">—</span>}</td>
                      <td>
                        {accepted ? (
                          <div className="la-progress">
                            <span className="ui-bar" aria-hidden="true"><i style={{ width: `${accepted.subject_count ? Math.round((accepted.accepted_count / accepted.subject_count) * 100) : 100}%` }} /></span>
                            <small>{accepted.accepted_count}/{accepted.subject_count} đã đồng ý{accepted.declined_count ? `, ${accepted.declined_count} từ chối` : ""}</small>
                          </div>
                        ) : <span className="al-muted">{document.requires_acceptance ? "Chưa có phiên bản hiệu lực" : "Không yêu cầu"}</span>}
                      </td>
                      <td className="al-nowrap">{legalDateTime(lastChange(document))}</td>
                      <td className="al-end">
                        {(document.current || document.draft) && <a className="ui-btn ui-btn-sm" href={legalAdminPath(document.document_type, `/phien-ban/${document.current?.version_number ?? "nhap"}/pdf`)} aria-label={`Xuất PDF ${document.title}, ${document.current ? `phiên bản ${document.current.version_number}` : "bản nháp"}`}><SidebarIcon name="download" />Xuất PDF</a>}
                        {document.status === "active" && <Link className="ui-btn ui-btn-sm" href={legalAdminPath(document.document_type, "/soan-thao")} aria-label={`${document.draft ? "Soạn tiếp" : "Soạn thảo"} ${document.title}`}>{document.draft ? "Soạn tiếp" : "Soạn thảo"}</Link>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ui-card">
        <header className="ui-card-head"><h2>Thông báo và chấp thuận</h2></header>
        <ul className="la-notes">
          <li>Khi xuất bản, bạn chọn có gửi <b>thông báo trong trang quản lý</b> tới tất cả cửa hàng hay không. Thông báo cũng gửi được sau, từ lịch sử phiên bản (ví dụ trước ngày có hiệu lực).</li>
          <li>Thông báo trong ứng dụng có thể bị tắt chung tại <Link className="ui-link" href="/admin/settings?tab=notifications">Cài đặt thông báo</Link>; khi tắt, việc gửi thông báo pháp lý sẽ báo lỗi.</li>
          <li>Thay đổi <b>quan trọng</b> có thể yêu cầu người dùng chấp thuận lại. Thay đổi nhỏ không bao giờ yêu cầu chấp thuận lại.</li>
          <li>Gửi email hàng loạt chưa được hỗ trợ trong đợt này.</li>
        </ul>
      </section>
    </main>
  );
}
