import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import SidebarIcon from "@/components/ui/sidebar-icon";
import StatCard from "@/components/ui/stat-card";
import Toast from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { featureEnabled } from "@/lib/mvp-features";
import { legalActorNames, legalAdminPath, legalDateTime, legalEventLabels, legalTypeFromSlug } from "@/lib/legal/admin";
import { getAdminLegalDocument, getLegalAcceptanceSummary, legalDocumentTypeLabels } from "@/lib/legal/documents";
import DocumentSettingsForm from "../document-settings-form";
import LegalAdminHeader from "../legal-admin-header";
import VersionActions from "../version-actions";
import VersionBadge from "../version-badge";
import "../../admin-list.css";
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
      <main className="admin-content ui-page">
        <LegalAdminHeader title={legalDocumentTypeLabels[type]} active={legalAdminPath(type)} />
        <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được tài liệu. Hãy tải lại trang. Nếu lỗi lặp lại, kiểm tra migration 202612010004.</p>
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
    <main className="admin-content ui-page">
      {message && <Toast message={message.text} variant={message.variant} />}
      <LegalAdminHeader
        title={document.title}
        active={legalAdminPath(type)}
        description={document.description || "Chưa có mô tả."}
        actions={<>
          {(current || draft) && <a className="ui-btn" href={versionPath(`${current?.version_number ?? "nhap"}/pdf`)}><SidebarIcon name="download" />{current ? "Xuất PDF" : "Xuất PDF bản nháp"}</a>}
          {current && active && !hiddenTheme && <Link className="ui-btn" href={`/phap-ly/${document.slug}`} target="_blank" rel="noopener"><SidebarIcon name="eye" />Xem trang công khai</Link>}
          {active && <Link className="ui-btn ui-btn-primary" href={legalAdminPath(type, "/soan-thao")}>{draft ? "Soạn tiếp bản nháp" : current ? "Soạn phiên bản mới" : "Soạn thảo"}</Link>}
        </>}
      />

      {!active && <p className="ui-alert ui-alert-warning" role="status">Tài liệu đang được lưu trữ: không hiện ở trang công khai, không yêu cầu chấp thuận và không chỉnh sửa được. Kích hoạt lại trong phần Cài đặt tài liệu bên dưới.</p>}
      {hiddenTheme && <p className="ui-alert ui-alert-warning" role="status">Theme Studio đang tắt trong phạm vi MVP, nên giấy phép giao diện chưa hiện ở trang công khai.</p>}

      <section className="ui-stats" data-count="3" aria-label="Tình trạng">
        <StatCard label="Phiên bản hiện hành" value={current ? `Phiên bản ${current.version_number}` : "Chưa xuất bản"}
          note={current ? `Hiệu lực từ ${legalDateTime(current.effective_at)}` : "Trang công khai đang hiện thông báo “Đang cập nhật”."} />
        <StatCard label="Bản nháp" value={draft ? "Đang soạn" : "Không có"}
          note={draft ? `Sửa lần cuối ${legalDateTime(draft.updated_at)} bởi ${names.get(draft.updated_by) ?? "quản trị viên"}` : "Bản nháp mới bắt đầu từ phiên bản mới nhất."} />
        <StatCard label="Chấp thuận" value={!document.requires_acceptance ? "Không bắt buộc" : acceptance ? `${acceptance.accepted_count}/${acceptance.subject_count} người dùng` : "Chưa áp dụng"}
          note={document.requires_acceptance
            ? acceptance ? <>Cần đạt phiên bản {acceptance.required_version_number} trở lên. <Link className="ui-link" href={`/admin/legal/chap-thuan?document=${document.id}`}>Xem lịch sử</Link></> : "Áp dụng khi có phiên bản đang hiệu lực."
            : "Tài liệu chỉ để đọc, không cần bấm đồng ý."} />
      </section>

      <section className="ui-card">
        <header className="ui-card-head">
          <h2>Lịch sử phiên bản</h2>
          {versions.filter((version) => version.status === "published").length >= 2 && current && current.version_number! > 1 && (
            <Link href={`${versionPath(current.version_number!)}?so-sanh=${current.version_number! - 1}`}>So sánh với phiên bản trước</Link>
          )}
        </header>
        {versions.length === 0 ? (
          <div className="ui-empty"><b>Chưa có phiên bản nào</b><p>Bắt đầu bằng cách soạn bản nháp đầu tiên.</p></div>
        ) : (
          <div className="ui-table-wrap al-wrap">
            <table className="ui-table">
              <thead>
                <tr><th scope="col">Phiên bản</th><th scope="col">Trạng thái</th><th scope="col">Thay đổi</th><th scope="col">Người chỉnh sửa</th><th scope="col">Xuất bản</th><th scope="col">Hiệu lực từ</th><th scope="col"><span className="sr-only">Thao tác</span></th></tr>
              </thead>
              <tbody>
                {versions.map((version) => {
                  const label = version.status === "draft" ? "nhap" : version.version_number!;
                  const published = version.status === "published";
                  return (
                    <tr key={version.id}>
                      <td className="al-nowrap"><Link href={versionPath(label)}><b>{published ? `Phiên bản ${version.version_number}` : "Bản nháp"}</b></Link>{version.restored_from_version_id && <small>Khôi phục từ bản cũ</small>}</td>
                      <td><VersionBadge state={version.state} />{notified.has(version.id) && <small>Đã gửi thông báo</small>}</td>
                      <td className="la-change">
                        {version.change_level ? <b>{version.change_level === "major" ? "Quan trọng" : "Nhỏ"}</b> : !version.change_summary && <span className="al-muted">—</span>}
                        {version.requires_reacceptance && <small>Yêu cầu chấp thuận lại</small>}
                        {version.change_summary && <p title={version.change_summary}>{version.change_summary}</p>}
                      </td>
                      <td className="la-actor">{names.get(version.published_by ?? version.updated_by) ?? "—"}<small>{legalDateTime(version.updated_at)}</small></td>
                      <td className="al-nowrap">{legalDateTime(version.published_at)}</td>
                      <td className="al-nowrap">{legalDateTime(version.effective_at)}</td>
                      <td className="al-end">
                        <Link className="ui-btn ui-btn-sm" href={versionPath(label)} aria-label={published ? `Xem phiên bản ${version.version_number}` : "Xem bản nháp"}>Xem</Link>
                        <VersionActions documentId={document.id} versionId={version.id} versionNumber={version.version_number}
                          pdfHref={versionPath(`${label}/pdf`)}
                          compareHref={current && version.id !== current.id ? `${versionPath(label)}?so-sanh=${current.version_number}` : null}
                          editorPath={legalAdminPath(type, "/soan-thao")}
                          canRestore={published && active && !draft}
                          canNotify={published && active && !notified.has(version.id) && version.state !== "superseded"} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="la-two">
        <section className="ui-card">
          <header className="ui-card-head"><h2>Cài đặt tài liệu</h2></header>
          <DocumentSettingsForm documentId={document.id} title={document.title} description={document.description}
            requiresAcceptance={document.requires_acceptance} status={document.status} />
        </section>
        <section className="ui-card">
          <header className="ui-card-head"><h2>Nhật ký thao tác</h2><span>50 thao tác gần nhất</span></header>
          {events.length === 0 ? <div className="ui-empty"><b>Chưa có thao tác nào</b></div> : (
            <ol className="al-rows la-log" tabIndex={0} aria-label="Nhật ký thao tác">
              {events.map((event) => (
                <li key={event.id}><div>
                  <b>{legalEventLabels[event.action] ?? event.action}</b>
                  {typeof event.detail.version_number === "number" && <span>, phiên bản {event.detail.version_number}</span>}
                  {typeof event.detail.from_version === "number" && <span>, từ phiên bản {event.detail.from_version}</span>}
                  <small>{legalDateTime(event.created_at)}, {names.get(event.actor_id) ?? "quản trị viên"}</small>
                  {typeof event.detail.note === "string" && <small>Ghi chú: {event.detail.note}</small>}
                </div></li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </main>
  );
}
