import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import LegalLayout, { LegalContact, LegalIcon, legalTypeIcons } from "@/components/legal/legal-layout";
import { legalDate } from "@/lib/legal/admin";
import { legalTypeIsPublic, listPublicLegalDocuments } from "@/lib/legal/documents";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";

export const metadata: Metadata = {
  title: "Pháp lý",
  description: "Điều khoản dịch vụ, chính sách bảo mật và các văn bản pháp lý của nền tảng.",
  alternates: { canonical: "/phap-ly" },
};

export default async function LegalIndexPage() {
  await connection();
  const [settingsResult, result] = await Promise.all([getPlatformSettings({ anonymous: true }), listPublicLegalDocuments()]);
  const settings = settingsResult.settings ?? defaultPlatformSettings;
  const documents = (result.data ?? []).filter((doc) => legalTypeIsPublic(doc.document_type));

  return (
    <LegalLayout
      settings={settings}
      title="Pháp lý"
      documents={documents}
      intro={<p>Các văn bản quy định việc sử dụng {settings.platform_name} và cách chúng tôi bảo vệ dữ liệu của bạn.</p>}
    >
      {documents.length ? (
        <div className="legal-cards">
          {documents.map((doc) => (
            <Link className="legal-card" key={doc.slug} href={`/phap-ly/${doc.slug}`}>
              <LegalIcon name={legalTypeIcons[doc.document_type]} />
              <b>{doc.title}</b>
              {doc.description && <span>{doc.description}</span>}
              <small>Phiên bản {doc.version_number} · hiệu lực từ {legalDate(doc.effective_at)}{doc.upcoming_effective_at ? ` · có phiên bản mới từ ${legalDate(doc.upcoming_effective_at)}` : ""}</small>
              <i>Đọc văn bản →</i>
            </Link>
          ))}
        </div>
      ) : (
        <div className="legal-unavailable" role="status">
          <LegalIcon name="layers" />
          <h2>Các văn bản đang được cập nhật</h2>
          <p>{result.error ? "Chưa tải được danh sách văn bản. Bạn hãy thử lại sau ít phút." : "Điều khoản dịch vụ và chính sách bảo mật sẽ được công bố tại đây. Nếu bạn cần thông tin ngay, hãy liên hệ với chúng tôi."}</p>
          <LegalContact settings={settings} />
        </div>
      )}
    </LegalLayout>
  );
}
