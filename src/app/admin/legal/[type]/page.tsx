import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Toast from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { featureEnabled } from "@/lib/mvp-features";
import { legalActorNames, legalAdminPath, legalDateTime, legalEventLabels, legalTypeFromSlug, legalVersionStateLabels } from "@/lib/legal/admin";
import { getAdminLegalDocument, getLegalAcceptanceSummary, legalDocumentTypeLabels } from "@/lib/legal/documents";
import DocumentSettingsForm from "../document-settings-form";
import LegalAdminHeader from "../legal-admin-header";
import VersionActions from "../version-actions";
import "../legal-admin.css";

const messages: Record<string, { text: string; variant: "success" | "warning" }> = {
  published: { text: "Đã xuất bản phiên bản mới.", variant: "success" },
  "published-notify-failed": { text: "Đã xuất bản, nhưng chưa gửi được thông báo. Bạn có thể gửi lại trong lịch sử phiên bản.", variant: "warning" },
  "draft-discarded": { text: "Đã hủy bản nháp.", variant: "success" },
};

export async function generateMetadata({ params }: { params: Promise<{ type: string }> }) {
  const type = legalTypeFromSlug((await params).type);
  return { title: `${type ? legalDocumentTypeLabels[type] : "Tài liệu"} | Pháp lý | Quản trị` };
}

export default async function LegalDocumentPage({ params, searchParams }: {
  params: Promise<{ type: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  await connection();
  const [supabase, route, query] = await Promise.all([createClient(), params, searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const type = legalTypeFromSlug(route.type);
  if (!type) notFound();

  const [result, summary] = await Promise.all([getAdminLegalDocument(supabase, type), getLegalAcceptanceSummary(supabase)]);
  if (result.error) {
    return (
      <main className="admin-content la-page">
        <LegalAdminHeader title={legalDocumentTypeLabels[type]} current={type} crumbs={[{ label: legalDocumentTypeLabels[type] }]} />
        <div className="la-state is-error" role="alert"><b>Chưa tải được tài liệu.</b><p>Hãy tải lại trang. Nếu lỗi lặp lại, kiểm tra migration 202612010004.</p></div>
      </main>
    );
  }
  if (!result.data) notFound();

  const { document, versions, current, draft, events } = result.data;
  const names = await legalActorNames(supabase, [
    ...versions.flatMap((version) => [version.updated_by, version.published_by]),
    ...events.map((event) => event.actor_id),
  ]);
  const notified = new Set(events.filter((event) => event.action === "notified").map((event) => event.version_id));
  const acceptance = (summary.data ?? []).find((row) => row.document_id === document.id);
  const active = document.status === "active";
  const message = query.message ? messages[query.message] : undefined;
  const hiddenTheme = type === "theme_license" && !featureEnabled("themeStudio");
  const versionPath = (label: string | number) => legalAdminPath(type, `/phien-ban/${label}`);

  return (
    <main className="admin-content la-page">
      {message && <Toast message={message.text} variant={message.variant} />}
      <LegalAdminHeader
        title={document.title}
        current={type}
        crumbs={[{ label: legalDocumentTypeLabels[type] }]}
        description={<>{document.description || "Chưa có mô tả."}</>}
        actions={<>
          {current && active && !hiddenTheme && <Link className="la-button" href={`/phap-ly/${document.slug}`} target="_blank" rel="noopener">Xem trang công khai ↗</Link>}
          {active && <Link className="la-button is-primary" href={legalAdminPath(type, "/soan-thao")}>{draft ? "Soạn tiếp bản nháp" : current ? "Soạn phiên bản mới" : "Soạn thảo"}</Link>}
        </>}
      />

      {!active && <p className="la-state is-warning" role="status">Tài liệu đang được lưu trữ: không hiện ở trang công khai, không yêu cầu chấp thuận và không chỉnh sửa được. Kích hoạt lại trong phần Cài đặt bên dưới.</p>}
      {hiddenTheme && <p className="la-state is-warning" role="status">Theme Studio đang tắt trong phạm vi MVP, nên giấy phép giao diện chưa hiện ở trang công khai.</p>}

      <section className="la-summary-grid" aria-label="Tình trạng">
        <div className="la-summary-card">
          <span>Phiên bản hiện hành</span>
          <b>{current ? `Phiên bản ${current.version_number}` : "Chưa xuất bản"}</b>
          <small>{current ? `Hiệu lực từ ${legalDateTime(current.effective_at)}` : "Trang công khai đang hiện thông báo “Đang cập nhật”."}</small>
        </div>
        <div className="la-summary-card">
          <span>Bản nháp</span>
          <b>{draft ? "Đang soạn" : "Không có"}</b>
          <small>{draft ? `Sửa lần cuối ${legalDateTime(draft.updated_at)} bởi ${names.get(draft.updated_by) ?? "quản trị viên"}` : "Bấm “Soạn” để bắt đầu từ phiên bản hiện hành."}</small>
        </div>
        <div className="la-summary-card">
          <span>Chấp thuận</span>
          <b>{!document.requires_acceptance ? "Không bắt buộc" : acceptance ? `${acceptance.accepted_count}/${acceptance.subject_count} người dùng` : "Chưa áp dụng"}</b>
          <small>{document.requires_acceptance
            ? acceptance ? <>Cần đạt phiên bản {acceptance.required_version_number} trở lên. <Link className="la-link" href={`/admin/legal/chap-thuan?document=${document.id}`}>Xem lịch sử</Link></> : "Áp dụng khi có phiên bản đang hiệu lực."
            : "Tài liệu chỉ để đọc, không cần bấm đồng ý."}</small>
        </div>
      </section>

      <section className="la-panel">
        <header className="la-panel-header">
          <h2>Lịch sử phiên bản</h2>
          {versions.filter((version) => version.status === "published").length >= 2 && current && (
            <Link className="la-link" href={`${versionPath(current.version_number!)}?so-sanh=${current.version_number! - 1}`}>So sánh hai phiên bản gần nhất</Link>
          )}
        </header>
        {versions.length === 0 ? (
          <div className="la-empty"><p>Chưa có phiên bản nào. Bắt đầu bằng cách soạn bản nháp đầu tiên.</p></div>
        ) : (
          <div className="la-table-wrap">
            <table className="la-table">
              <thead>
                <tr><th scope="col">Phiên bản</th><th scope="col">Trạng thái</th><th scope="col">Mức độ</th><th scope="col">Ghi chú thay đổi</th><th scope="col">Người chỉnh sửa</th><th scope="col">Xuất bản</th><th scope="col">Hiệu lực từ</th><th scope="col"><span className="la-visually-hidden">Thao tác</span></th></tr>
              </thead>
              <tbody>
                {versions.map((version) => {
                  const label = version.status === "draft" ? "nhap" : version.version_number!;
                  return (
                    <tr key={version.id}>
                      <td><b>{version.status === "draft" ? "Bản nháp" : `v${version.version_number}`}</b>{version.restored_from_version_id && <small>Khôi phục từ phiên bản cũ</small>}</td>
                      <td><span className={`la-chip is-${version.state}`}>{legalVersionStateLabels[version.state]}</span>{notified.has(version.id) && <small>Đã gửi thông báo</small>}</td>
                      <td>{version.change_level === "major" ? <>Quan trọng{version.requires_reacceptance && <small>Yêu cầu chấp thuận lại</small>}</> : version.change_level === "minor" ? "Nhỏ" : "—"}</td>
                      <td className="la-cell-wrap">{version.change_summary || <span className="la-muted">—</span>}</td>
                      <td>{names.get(version.published_by ?? version.updated_by) ?? "—"}<small>{legalDateTime(version.updated_at)}</small></td>
                      <td>{legalDateTime(version.published_at)}</td>
                      <td>{legalDateTime(version.effective_at)}</td>
                      <td className="la-row-actions">
                        <Link className="la-link-button" href={versionPath(label)}>Xem</Link>
                        {current && version.id !== current.id && <Link className="la-link-button" href={`${versionPath(label)}?so-sanh=${current.version_number}`}>So sánh</Link>}
                        {version.status === "published" && (
                          <VersionActions documentId={document.id} versionId={version.id} versionNumber={version.version_number!}
                            editorPath={legalAdminPath(type, "/soan-thao")}
                            canRestore={active && !draft} canNotify={active && !notified.has(version.id) && version.state !== "superseded"} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="la-two-columns">
        <section className="la-panel">
          <header className="la-panel-header"><h2>Cài đặt tài liệu</h2></header>
          <DocumentSettingsForm documentId={document.id} title={document.title} description={document.description}
            requiresAcceptance={document.requires_acceptance} status={document.status} />
        </section>
        <section className="la-panel">
          <header className="la-panel-header"><h2>Nhật ký thao tác</h2><small className="la-muted">50 thao tác gần nhất</small></header>
          {events.length === 0 ? <div className="la-empty"><p>Chưa có thao tác nào.</p></div> : (
            <ol className="la-timeline">
              {events.map((event) => (
                <li key={event.id}>
                  <b>{legalEventLabels[event.action] ?? event.action}</b>
                  {typeof event.detail.version_number === "number" && <span> · phiên bản {event.detail.version_number}</span>}
                  {typeof event.detail.from_version === "number" && <span> · từ phiên bản {event.detail.from_version}</span>}
                  <small>{legalDateTime(event.created_at)} · {names.get(event.actor_id) ?? "quản trị viên"}</small>
                  {typeof event.detail.note === "string" && <p>{event.detail.note}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </main>
  );
}
