import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { legalAdminPath, legalTypeFromSlug } from "@/lib/legal/admin";
import type { LegalContent } from "@/lib/legal/content";
import { getAdminLegalDocument, getAdminLegalVersion, legalDocumentTypeLabels } from "@/lib/legal/documents";
import LegalAdminHeader from "../../legal-admin-header";
import LegalEditor from "../../legal-editor";
import "../../legal-admin.css";

export async function generateMetadata({ params }: { params: Promise<{ type: string }> }) {
  const type = legalTypeFromSlug((await params).type);
  return { title: `Soạn ${type ? legalDocumentTypeLabels[type] : "tài liệu"} | Pháp lý | Quản trị` };
}

export default async function LegalEditorPage({ params }: { params: Promise<{ type: string }> }) {
  await connection();
  const [supabase, route] = await Promise.all([createClient(), params]);
  await requirePlatformPermission(supabase, "content.manage");
  const type = legalTypeFromSlug(route.type);
  if (!type) notFound();

  const result = await getAdminLegalDocument(supabase, type);
  if (!result.data) {
    if (!result.error) notFound();
    return <main className="admin-content la-page"><div className="la-state is-error" role="alert"><b>Chưa tải được tài liệu.</b><p>Hãy tải lại trang.</p></div></main>;
  }
  const { document, versions, current, draft } = result.data;
  const detailPath = legalAdminPath(type);
  const header = (
    <LegalAdminHeader title={`Soạn thảo: ${document.title}`} current={type}
      crumbs={[{ label: legalDocumentTypeLabels[type], href: detailPath }, { label: "Soạn thảo" }]}
      description="Nội dung chỉ được công bố khi bạn bấm Xuất bản. Bản nháp không hiện ở trang công khai." />
  );

  if (document.status !== "active") {
    return (
      <main className="admin-content la-page">
        {header}
        <div className="la-state is-warning" role="status"><b>Tài liệu đang được lưu trữ.</b><p>Kích hoạt lại tài liệu trước khi soạn phiên bản mới. <Link className="la-link" href={detailPath}>Về trang tài liệu</Link></p></div>
      </main>
    );
  }

  // Start from the draft, otherwise from the newest published version, otherwise from an empty document.
  const published = versions.filter((version) => version.status === "published");
  const source = draft ?? published[0] ?? null;
  let initialContent: LegalContent = { sections: [] };
  let initialTitle = document.title;
  if (source) {
    const loaded = await getAdminLegalVersion(supabase, source.id);
    if (!loaded.data || !loaded.data.content) {
      return (
        <main className="admin-content la-page">
          {header}
          <div className="la-state is-error" role="alert"><b>Chưa mở được nội dung.</b><p>{loaded.data?.contentError ?? "Hãy tải lại trang."}</p></div>
        </main>
      );
    }
    initialContent = loaded.data.content;
    initialTitle = loaded.data.version.title;
  }

  const others = await supabase.from("legal_documents").select("slug, title").eq("scope", "platform").eq("status", "active").neq("id", document.id).order("sort_order");
  const internalLinks = (others.data ?? []).map((other) => ({ label: `Văn bản: ${other.title}`, href: `/phap-ly/${other.slug}` }));
  const latestEffective = published.map((version) => version.effective_at!).sort().at(-1) ?? null;
  const basedOn = draft ? "Bản nháp" : published[0]
    ? `Bắt đầu từ phiên bản ${published[0].version_number}${current && current.id !== published[0].id ? " (đã lên lịch)" : ""}. Lưu để tạo bản nháp.`
    : "Văn bản mới. Lưu để tạo bản nháp.";

  return (
    <main className="admin-content la-page la-editor-page">
      {header}
      <LegalEditor
        documentId={document.id}
        documentLabel={legalDocumentTypeLabels[type]}
        detailPath={detailPath}
        requiresAcceptance={document.requires_acceptance}
        draft={draft ? { versionId: draft.id, updatedAt: draft.updated_at } : null}
        initialTitle={initialTitle}
        initialContent={initialContent}
        basedOn={basedOn}
        nextVersionNumber={(published[0]?.version_number ?? 0) + 1}
        latestEffectiveAt={latestEffective}
        internalLinks={internalLinks}
      />
    </main>
  );
}
