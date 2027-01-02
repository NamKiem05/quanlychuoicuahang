import Link from "next/link";
import type { ReactNode } from "react";
import CosmicSky from "@/components/platform/landing/cosmic-sky";
import { signupLabelFor } from "@/components/platform/landing-content";
import { Icon } from "@/components/platform/landing-icons";
import LandingPageFrame from "@/components/platform/landing-page-frame";
import type { PlatformSettings } from "@/lib/platform-settings";
import type { LegalDocumentType } from "@/lib/legal/documents";
import LegalToc from "./legal-toc";
import "./legal.css";

/** A document shown in the switcher under the title (published documents only). */
export type LegalNavDocument = { slug: string; title: string; document_type: LegalDocumentType };

const iconPaths = {
  terms: "M7 3h7l5 5v13H7zM14 3v5h5M10 12h6M10 16h6",
  privacy: "M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6zM9 12l2 2 4-4",
  payment: "M3 6h18v12H3zM3 10h18M7 15h4",
  cookie: "M12 3a9 9 0 109 9 3 3 0 01-3-3 3 3 0 01-3-3 3 3 0 01-3-3zM8.5 11h.01M12 16h.01M15.5 13h.01",
  theme: "M4 4h16v16H4zM4 9h16M9 9v11",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  phone: "M6.6 3h3l1.5 4.5-2 1.3a11 11 0 005.1 5.1l1.3-2L20 13.4v3A2 2 0 0118 18.4 15 15 0 013.6 6 2 2 0 015.6 3z",
  support: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  calendar: "M5 5h14v15H5zM5 9h14M9 3v4M15 3v4",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  rules: "M6 3h12v18H6zM9 7h6M9 11h6M9 15h4",
  scale: "M12 4v16M8 20h8M5 7h14M5 7l-3 6a3 3 0 006 0zM19 7l-3 6a3 3 0 006 0z",
} as const;
export type LegalIconName = keyof typeof iconPaths;

export const legalTypeIcons: Record<LegalDocumentType, LegalIconName> = {
  terms_of_service: "terms",
  privacy_policy: "privacy",
  payment_policy: "payment",
  cookie_policy: "cookie",
  theme_license: "theme",
  operating_rules: "rules",
  dispute_resolution: "scale",
};

export function LegalIcon({ name }: { name: LegalIconName }) {
  return (
    <svg className="legal-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={iconPaths[name]} />
    </svg>
  );
}

/** How to reach the operator, from the platform settings (admin → Cài đặt). */
export function LegalContact({ settings }: { settings: PlatformSettings }) {
  return (
    <ul className="legal-contact">
      {settings.contact_email && (
        <li><LegalIcon name="mail" /><span>Email</span><a href={`mailto:${settings.contact_email}`}>{settings.contact_email}</a></li>
      )}
      {settings.support_phone && (
        <li><LegalIcon name="phone" /><span>Điện thoại</span><a href={`tel:${settings.support_phone}`}>{settings.support_phone}</a></li>
      )}
      <li><LegalIcon name="support" /><span>Chủ cửa hàng</span><b>Mục Yêu cầu hỗ trợ trong trang quản lý</b></li>
    </ul>
  );
}

/** "Chính sách bảo mật": the words after the kind of document carry the colour, like the headings of the homepage. */
function LegalTitle({ title }: { title: string }) {
  const [, kind, subject] = /^(Chính sách|Điều khoản|Quy chế|Giấy phép)\s+(.+)$/.exec(title) ?? [];
  return <h1>{subject ? <>{kind} <span className="ld-accent">{subject}</span></> : title}</h1>;
}

/** Shared frame of the legal pages: the header, sky and footer of the homepage around the document and its contents. */
export default function LegalLayout({ settings, title, documents, currentSlug, meta, notice, intro, toc, actions, children }: {
  settings: PlatformSettings;
  title: string;
  documents: LegalNavDocument[];
  currentSlug?: string;
  meta?: ReactNode;
  notice?: ReactNode;
  intro?: ReactNode;
  toc?: { id: string; title: string }[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  const switcher = currentSlug && documents.length > 1;
  return (
    <LandingPageFrame page="/phap-ly" settings={settings} signupLabel={signupLabelFor([])} backdrop={<CosmicSky />}>
      <div className="landing-container">
        <header className="legal-hero">
          <nav className="legal-breadcrumb" aria-label="Vị trí trang">
            <Link href="/">Trang chủ</Link>
            <span aria-hidden="true">/</span>
            {currentSlug ? <Link href="/phap-ly">Pháp lý</Link> : <span>Pháp lý</span>}
          </nav>
          <LegalTitle title={title} />
          {meta && <div className="legal-meta">{meta}</div>}
          {notice}
          {intro && <div className="legal-intro">{intro}</div>}
          {(switcher || actions) && (
            <div className="legal-hero-actions">
              {switcher && (
                <nav className="legal-switch" aria-label="Văn bản pháp lý">
                  {documents.map((doc) => (
                    <Link key={doc.slug} href={`/phap-ly/${doc.slug}`} aria-current={doc.slug === currentSlug ? "page" : undefined}>
                      <LegalIcon name={legalTypeIcons[doc.document_type]} />{doc.title}
                    </Link>
                  ))}
                </nav>
              )}
              {actions}
            </div>
          )}
        </header>

        <div className={toc?.length ? "legal-body has-toc" : "legal-body"}>
          {toc?.length ? <LegalToc items={toc} /> : null}
          <article className="legal-article">
            {children}
            {toc?.length ? <a className="legal-to-top" href="#platform-home"><Icon name="up" size={17} />Lên đầu trang</a> : null}
          </article>
        </div>
      </div>
    </LandingPageFrame>
  );
}
