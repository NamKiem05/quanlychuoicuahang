import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { legalActorNames, legalAdminPath, legalDateTime, legalTypeFromSlug, legalVersionStateLabels } from "@/lib/legal/admin";
import { compareLegalContent, type LegalTextChange } from "@/lib/legal/compare";
import { getAdminLegalDocument, getAdminLegalVersion, legalDocumentTypeLabels } from "@/lib/legal/documents";
import { LegalRichText } from "@/lib/legal/render";
import LegalAdminHeader from "../../../legal-admin-header";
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
    return <main className="admin-content la-page"><div className="la-state is-error" role="alert"><b>Chưa tải được tài liệu.</b></div></main>;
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
    <main className="admin-content la-page">
      <LegalAdminHeader
        title={`${document.title} — ${label(selected)}`}
        current={type}
        crumbs={[{ label: legalDocumentTypeLabels[type], href: detailPath }, { label: label(selected) }]}
        actions={<Link className="la-button" href={detailPath}>← Lịch sử phiên bản</Link>}
      />

      <dl className="la-version-meta">
        <div><dt>Trạng thái</dt><dd><span className={`la-chip is-${selected.state}`}>{legalVersionStateLabels[selected.state]}</span></dd></div>
        <div><dt>Mức độ thay đổi</dt><dd>{selected.change_level === "major" ? `Quan trọng${selected.requires_reacceptance ? " · yêu cầu chấp thuận lại" : ""}` : selected.change_level === "minor" ? "Nhỏ" : "—"}</dd></div>
        <div><dt>Xuất bản</dt><dd>{legalDateTime(selected.published_at)}{selected.published_by && <small>{names.get(selected.published_by) ?? ""}</small>}</dd></div>
        <div><dt>Hiệu lực từ</dt><dd>{legalDateTime(selected.effective_at)}</dd></div>
        <div><dt>Sửa lần cuối</dt><dd>{legalDateTime(selected.updated_at)}<small>{names.get(selected.updated_by) ?? ""}</small></dd></div>
        {selected.change_summary && <div className="is-wide"><dt>Ghi chú thay đổi</dt><dd>{selected.change_summary}</dd></div>}
      </dl>

      <form className="la-compare-form" action={legalAdminPath(type, `/phien-ban/${routeLabel(selected)}`)}>
        <label>
          So sánh với
          <select name="so-sanh" defaultValue={other ? routeLabel(other) : ""}>
            <option value="">— Không so sánh —</option>
            {versions.filter((version) => version.id !== selected.id).map((version) => (
              <option key={version.id} value={routeLabel(version)}>{label(version)} · {legalVersionStateLabels[version.state]}</option>
            ))}
          </select>
        </label>
        <label className="la-check is-inline"><input type="checkbox" name="chi-thay-doi" value="1" defaultChecked={onlyChanges} /><span>Chỉ hiện mục thay đổi</span></label>
        <button type="submit" className="la-button">Xem</button>
      </form>

      {!loaded.data?.content ? (
        <div className="la-state is-error" role="alert"><b>Chưa mở được nội dung.</b><p>{loaded.data?.contentError ?? "Hãy tải lại trang."}</p></div>
      ) : comparison ? (
        <section className="la-panel la-diff" aria-label="So sánh phiên bản">
          <header className="la-panel-header">
            <h2>{label(comparison.before)} → {label(comparison.after)}</h2>
            <p className="la-diff-legend">
              <span className="la-chip is-added">{comparison.result.counts.added} mục mới</span>
              <span className="la-chip is-removed">{comparison.result.counts.removed} đã xóa</span>
              <span className="la-chip is-changed">{comparison.result.counts.changed} đã sửa</span>
              <span className="la-chip is-muted">{comparison.result.counts.unchanged} không đổi</span>
            </p>
          </header>
          {comparison.result.intro && <article className="la-diff-section is-changed"><h3>Đoạn mở đầu <span className="la-chip is-changed">Đã sửa</span></h3><Changes parts={comparison.result.intro} /></article>}
          {comparison.result.sections.filter((section) => !onlyChanges || section.status !== "unchanged").map((section) => (
            <article key={`${section.status}:${section.id}`} className={`la-diff-section is-${section.status}`}>
              <h3>
                {section.titleChanges ? <Changes parts={section.titleChanges} inline /> : section.title}
                <span className={`la-chip is-${section.status === "unchanged" ? "muted" : section.status}`}>{statusLabels[section.status]}</span>
                {section.moved && <span className="la-chip is-muted">Đổi vị trí</span>}
              </h3>
              {section.status === "unchanged" ? <p className="la-muted">Nội dung không đổi.</p> : <Changes parts={section.bodyChanges} />}
            </article>
          ))}
          {onlyChanges && comparison.result.sections.every((section) => section.status === "unchanged") && !comparison.result.intro && (
            <div className="la-empty"><p>Hai phiên bản có nội dung giống nhau.</p></div>
          )}
        </section>
      ) : (
        <article className="la-preview" aria-label="Nội dung phiên bản">
          <h1>{selected.title}</h1>
          {loaded.data.content.intro && <div className="la-preview-intro"><LegalRichText doc={loaded.data.content.intro} /></div>}
          {loaded.data.content.sections.map((section, index) => (
            <section key={section.id} id={section.id}>
              <h2>{index + 1}. {section.title}</h2>
              <LegalRichText doc={section.body} />
            </section>
          ))}
          {loaded.data.content.sections.length === 0 && <p className="la-muted">Bản nháp chưa có mục nào.</p>}
        </article>
      )}
    </main>
  );
}
