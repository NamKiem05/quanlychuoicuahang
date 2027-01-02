import { notFound } from "next/navigation";
import { connection } from "next/server";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { legalActorNames, legalAdminPath, legalDateTime, legalTypeFromSlug, legalVersionStateLabels } from "@/lib/legal/admin";
import { compareLegalContent, type LegalTextChange } from "@/lib/legal/compare";
import { getAdminLegalDocument, getAdminLegalVersion, legalDocumentTypeLabels } from "@/lib/legal/documents";
import { LegalRichText } from "@/lib/legal/render";
import LegalAdminHeader from "../../../legal-admin-header";
import VersionBadge from "../../../version-badge";
import "../../../../admin-list.css";
import "../../../legal-admin.css";

export async function generateMetadata({ params }: { params: Promise<{ type: string; version: string }> }) {
  const { type: slug, version } = await params;
  const type = legalTypeFromSlug(slug);
  return { title: `${version === "nhap" ? "Bản nháp" : `Phiên bản ${version}`} · ${type ? legalDocumentTypeLabels[type] : "Tài liệu"} | Quản trị` };
}

function Changes({ parts, inline = false }: { parts: LegalTextChange[]; inline?: boolean }) {
  const content = parts.map((part, index) => part.added ? <ins key={index}>{part.value}</ins> : part.removed ? <del key={index}>{part.value}</del> : <span key={index}>{part.value}</span>);
  return inline ? <span className="la-diff-inline">{content}</span> : <p className="la-diff-text">{content}</p>;
}

const statusLabels = { added: "Mục mới", removed: "Đã xóa", changed: "Đã sửa", unchanged: "Không đổi" } as const;
const statusTones = { added: " ui-badge-success", removed: " ui-badge-danger", changed: " ui-badge-warning", unchanged: "" } as const;

export default async function LegalVersionPage({ params, searchParams }: {
  params: Promise<{ type: string; version: string }>;
  searchParams: Promise<{ "so-sanh"?: string; "chi-thay-doi"?: string }>;
}) {
  await connection();
  const [supabase, route, query] = await Promise.all([createClient(), params, searchParams]);
  await requirePlatformPermission(supabase, "content.manage");
  const type = legalTypeFromSlug(route.type);
  if (!type) notFound();
  const result = await getAdminLegalDocument(supabase, type);
  if (!result.data) {
    if (!result.error) notFound();
    return <main className="admin-content ui-page">
      <LegalAdminHeader title={legalDocumentTypeLabels[type]} back={{ label: legalDocumentTypeLabels[type], href: legalAdminPath(type) }} />
      <p className="ui-alert ui-alert-danger" role="alert">Chưa tải được tài liệu. Hãy tải lại trang.</p>
    </main>;
  }
  const { document, versions } = result.data;
  const findVersion = (label: string | undefined) => label === "nhap"
    ? versions.find((version) => version.status === "draft")
    : /^[1-9]\d{0,5}$/.test(label ?? "") ? versions.find((version) => version.version_number === Number(label)) : undefined;
  const selected = findVersion(route.version);
  if (!selected) notFound();
  const other = query["so-sanh"] ? findVersion(query["so-sanh"]) : undefined;

  const [loaded, otherLoaded] = await Promise.all([
    getAdminLegalVersion(supabase, selected.id),
    other && other.id !== selected.id ? getAdminLegalVersion(supabase, other.id) : Promise.resolve(null),
  ]);
  const names = await legalActorNames(supabase, [selected.published_by, selected.updated_by]);
  const label = (version: typeof selected) => version.status === "draft" ? "Bản nháp" : `Phiên bản ${version.version_number}`;
  const detailPath = legalAdminPath(type);
  const routeLabel = (version: typeof selected) => version.status === "draft" ? "nhap" : String(version.version_number);
  const onlyChanges = query["chi-thay-doi"] === "1";

  // Compare older → newer whichever order the admin picked.
  const order = (version: typeof selected) => version.status === "draft" ? Number.MAX_SAFE_INTEGER : version.version_number!;
  const comparison = loaded.data?.content && otherLoaded?.data?.content
    ? order(other!) < order(selected)
      ? { before: other!, after: selected, result: compareLegalContent(otherLoaded.data.content, loaded.data.content) }
      : { before: selected, after: other!, result: compareLegalContent(loaded.data.content, otherLoaded.data.content) }
    : null;

  return (
    <main className="admin-content ui-page">
      <LegalAdminHeader title={`${document.title}: ${selected.status === "draft" ? "bản nháp" : `phiên bản ${selected.version_number}`}`} back={{ label: legalDocumentTypeLabels[type], href: detailPath }}
        actions={loaded.data?.content && <a className="ui-btn" href={`${detailPath}/phien-ban/${routeLabel(selected)}/pdf`}><SidebarIcon name="download" />Xuất PDF</a>} />

      <section className="ui-card" aria-label="Thông tin phiên bản">
        <dl className="la-version">
          <div><dt>Trạng thái</dt><dd><VersionBadge state={selected.state} /></dd></div>
          <div><dt>Mức độ thay đổi</dt><dd>{selected.change_level === "major" ? "Quan trọng" : selected.change_level === "minor" ? "Nhỏ" : "—"}{selected.requires_reacceptance && <small>Yêu cầu chấp thuận lại</small>}</dd></div>
          <div><dt>Xuất bản</dt><dd>{legalDateTime(selected.published_at)}{selected.published_by && <small>{names.get(selected.published_by) ?? ""}</small>}</dd></div>
          <div><dt>Hiệu lực từ</dt><dd>{legalDateTime(selected.effective_at)}</dd></div>
          <div><dt>Sửa lần cuối</dt><dd>{legalDateTime(selected.updated_at)}<small>{names.get(selected.updated_by) ?? ""}</small></dd></div>
          {selected.change_summary && <div className="is-wide"><dt>Ghi chú thay đổi</dt><dd>{selected.change_summary}</dd></div>}
        </dl>
      </section>

      <section className="ui-card" aria-label={comparison ? "So sánh phiên bản" : "Nội dung phiên bản"}>
        <form className="al-tools al-tools-first la-compare" action={legalAdminPath(type, `/phien-ban/${routeLabel(selected)}`)}>
          <label className="ui-field">So sánh với
            <select className="ui-select" name="so-sanh" defaultValue={other ? routeLabel(other) : ""}>
              <option value="">Không so sánh</option>
              {versions.filter((version) => version.id !== selected.id).map((version) => (
                <option key={version.id} value={routeLabel(version)}>{label(version)} ({legalVersionStateLabels[version.state].toLowerCase()})</option>
              ))}
            </select>
          </label>
          <label className="al-check"><input type="checkbox" name="chi-thay-doi" value="1" defaultChecked={onlyChanges} /><span>Chỉ hiện mục thay đổi</span></label>
          <button type="submit" className="ui-btn">Xem</button>
        </form>

        {!loaded.data?.content ? (
          <p className="ui-alert ui-alert-danger" role="alert">Chưa mở được nội dung. {loaded.data?.contentError ?? "Hãy tải lại trang."}</p>
        ) : comparison ? (
          <>
            <div className="la-diff-head">
              <h2>Từ {label(comparison.before).toLowerCase()} đến {label(comparison.after).toLowerCase()}</h2>
              <p className="al-badges">
                <span className="ui-badge ui-badge-success">{comparison.result.counts.added} mục mới</span>
                <span className="ui-badge ui-badge-danger">{comparison.result.counts.removed} đã xóa</span>
                <span className="ui-badge ui-badge-warning">{comparison.result.counts.changed} đã sửa</span>
                <span className="ui-badge">{comparison.result.counts.unchanged} không đổi</span>
              </p>
            </div>
            {comparison.result.intro && <article className="la-diff"><h3>Đoạn mở đầu <span className="ui-badge ui-badge-warning">Đã sửa</span></h3><Changes parts={comparison.result.intro} /></article>}
            {comparison.result.sections.filter((section) => !onlyChanges || section.status !== "unchanged").map((section) => (
              <article key={`${section.status}:${section.id}`} className="la-diff">
                <h3>
                  {section.titleChanges ? <Changes parts={section.titleChanges} inline /> : section.title}
                  <span className={`ui-badge${statusTones[section.status]}`}>{statusLabels[section.status]}</span>
                  {section.moved && <span className="ui-badge">Đổi vị trí</span>}
                </h3>
                {section.status === "unchanged" ? <p className="ui-note">Nội dung không đổi.</p> : <Changes parts={section.bodyChanges} />}
              </article>
            ))}
            {onlyChanges && comparison.result.sections.every((section) => section.status === "unchanged") && !comparison.result.intro && (
              <div className="ui-empty"><b>Hai phiên bản có nội dung giống nhau</b></div>
            )}
          </>
        ) : (
          <article className="la-preview">
            <h2 className="la-preview-title">{selected.title}</h2>
            {loaded.data.content.intro && <div><LegalRichText doc={loaded.data.content.intro} /></div>}
            {loaded.data.content.sections.map((section, index) => (
              <section key={section.id} id={section.id}>
                <h2>{index + 1}. {section.title}</h2>
                <LegalRichText doc={section.body} />
              </section>
            ))}
            {loaded.data.content.sections.length === 0 && <p className="ui-note">Bản nháp chưa có mục nào.</p>}
          </article>
        )}
      </section>
    </main>
  );
}
