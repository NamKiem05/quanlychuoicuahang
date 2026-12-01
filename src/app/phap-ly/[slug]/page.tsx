import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import LegalLayout, { LegalContact, LegalIcon, type LegalNavDocument } from "@/components/legal/legal-layout";
import LegalPrintButton from "@/components/legal/print-button";
import { legalDate, legalDateTime } from "@/lib/legal/admin";
import {
  getPublicLegalDocument, legalDocumentTypeLabels, legalTypeForPublicSlug, legalTypeIsPublic, listPublicLegalDocuments,
  listPublicLegalVersions,
} from "@/lib/legal/documents";
import { LegalRichText } from "@/lib/legal/render";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ "phien-ban"?: string }> };

/** "?phien-ban=3" → 3; anything else → undefined (and an invalid value → null). */
function requestedVersion(value: string | undefined) {
  if (value === undefined) return undefined;
  return /^[1-9]\d{0,5}$/.test(value) ? Number(value) : null;
}

// Shared by generateMetadata and the page within one request.
const loadDocument = cache((slug: string, version: number | undefined) => getPublicLegalDocument(slug, version));
const loadDocuments = cache(async () => {
  const result = await listPublicLegalDocuments();
  return (result.data ?? []).filter((doc) => legalTypeIsPublic(doc.document_type));
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const type = legalTypeForPublicSlug(slug);
  const version = requestedVersion(query["phien-ban"]);
  if (!type || !legalTypeIsPublic(type) || version === null) return { title: "Không tìm thấy văn bản", robots: { index: false } };
  const [document, documents] = await Promise.all([loadDocument(slug, version), loadDocuments()]);
  const summary = documents.find((doc) => doc.slug === slug);
  const title = document.data?.title ?? legalDocumentTypeLabels[type];
  return {
    title: version ? `${title} — phiên bản ${version}` : title,
    description: summary?.description || `${legalDocumentTypeLabels[type]} của nền tảng.`,
    alternates: { canonical: `/phap-ly/${slug}` },
    // Only the version in effect is indexed; old versions and "being updated" pages are not.
    robots: !document.data || version ? { index: false, follow: true } : undefined,
  };
}

export default async function LegalDocumentPage({ params, searchParams }: Props) {
  await connection();
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const type = legalTypeForPublicSlug(slug);
  const version = requestedVersion(query["phien-ban"]);
  if (!type || !legalTypeIsPublic(type) || version === null) notFound();

  const [settingsResult, document, documents, versions] = await Promise.all([
    getPlatformSettings({ anonymous: true }),
    loadDocument(slug, version),
    loadDocuments(),
    listPublicLegalVersions(slug),
  ]);
  const settings = settingsResult.settings ?? defaultPlatformSettings;
  const navigation: LegalNavDocument[] = documents.map(({ slug: docSlug, title, document_type }) => ({ slug: docSlug, title, document_type }));

  if (!document.data) {
    // An old version that does not exist is a 404; the document itself is simply not published yet.
    if (version !== undefined) notFound();
    return (
      <LegalLayout settings={settings} title={legalDocumentTypeLabels[type]} documents={navigation} currentSlug={slug}>
        <div className="legal-unavailable" role="status">
          <LegalIcon name="layers" />
          <h2>Văn bản đang được cập nhật</h2>
          <p>{document.error ? "Chưa tải được văn bản. Bạn hãy thử lại sau ít phút." : "Văn bản này đang được hoàn thiện và sẽ được công bố tại đây. Nếu bạn cần thông tin ngay, hãy liên hệ với chúng tôi."}</p>
          <LegalContact settings={settings} />
        </div>
      </LegalLayout>
    );
  }

  const page = document.data;
  const isCurrent = page.version_number === page.current_version_number;
  const toc = page.content.sections.map((section) => ({ id: section.id, title: section.title }));
  const history = versions.data ?? [];

  return (
    <LegalLayout
      settings={settings}
      title={page.title}
      documents={navigation}
      currentSlug={slug}
      toc={toc}
      actions={<LegalPrintButton />}
      meta={<>
        <span><LegalIcon name="layers" />Phiên bản {page.version_number}</span>
        <span><LegalIcon name="calendar" />Hiệu lực từ {legalDate(page.effective_at)}</span>
        <span>Công bố {legalDate(page.published_at)}</span>
      </>}
      notice={<>
        {!isCurrent && (
          <p className="legal-notice is-old" role="note">
            Bạn đang xem <b>phiên bản {page.version_number}</b>, đã được thay thế. <Link href={`/phap-ly/${slug}`}>Xem phiên bản hiện hành (phiên bản {page.current_version_number}) →</Link>
          </p>
        )}
        {isCurrent && page.upcoming_effective_at && (
          <p className="legal-notice" role="note">Phiên bản mới của văn bản này sẽ có hiệu lực từ <b>{legalDateTime(page.upcoming_effective_at)}</b>.</p>
        )}
      </>}
      intro={page.content.intro ? <LegalRichText doc={page.content.intro} /> : undefined}
    >
      {page.content.sections.map((section) => (
        <section key={section.id} id={section.id}>
          <h2>{section.title}</h2>
          <LegalRichText doc={section.body} />
        </section>
      ))}

      <aside className="legal-aside" aria-labelledby="legal-contact-title">
        <h2 id="legal-contact-title">Thông tin liên hệ</h2>
        <LegalContact settings={settings} />
      </aside>

      {history.length > 0 && (
        <aside className="legal-aside legal-history" aria-labelledby="legal-history-title">
          <h2 id="legal-history-title">Các phiên bản</h2>
          <ol>
            {history.map((item) => (
              <li key={item.version_number} aria-current={item.version_number === page.version_number ? "page" : undefined}>
                <Link href={item.version_number === page.current_version_number ? `/phap-ly/${slug}` : `/phap-ly/${slug}?phien-ban=${item.version_number}`}>
                  Phiên bản {item.version_number}
                </Link>
                <span>Hiệu lực từ {legalDate(item.effective_at)}{item.version_number === page.current_version_number ? " · Hiện hành" : ""}</span>
                {item.change_summary && <p>{item.change_summary}</p>}
              </li>
            ))}
          </ol>
        </aside>
      )}
    </LegalLayout>
  );
}
