import "./platform-home.css";
import "./landing/mock.css";
import "./platform-pages.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { jsonLdText } from "@/lib/seo/structured-data";
import type { PlatformSettings } from "@/lib/platform-settings";
import { signupHref } from "./landing-content";
import LandingFooter, { Brand, platformSupportHref } from "./landing-footer";
import { LandingNavigation, LandingTheme } from "./landing-interactions";
import { Icon } from "./landing-icons";

/**
 * Header, closing invitation and footer of the public GrowDesk pages beside the homepage.
 * `closing`: heading of the invitation, left out on pages that only inform. `backdrop`: drawn behind the whole page.
 */
export default function LandingPageFrame({ page, settings, signupLabel, structuredData = [], closing, backdrop, children }: {
  page: string; settings: PlatformSettings; signupLabel: string; structuredData?: object[]; closing?: string; backdrop?: ReactNode; children: ReactNode;
}) {
  return (
    <LandingTheme>
      {structuredData.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(structuredData) }} />}
      <a className="gd-skip" href="#noi-dung">Đến nội dung chính</a>
      <LandingNavigation page={page}><Brand name={settings.platform_name} logo={settings.logo_url} /></LandingNavigation>
      {backdrop}
      <main id="noi-dung" className="gd-page">
        {children}
        {closing && <section className="gd-page-closing">
          <div className="landing-container">
            <h2>{closing}</h2>
            <div className="gd-actions">
              <Link className="gd-button gd-button--primary" href={signupHref}>{signupLabel}<Icon name="arrow" size={17} /></Link>
              <a className="gd-button gd-button--outline" href={platformSupportHref(settings)}><Icon name="headset" size={19} />Liên hệ tư vấn</a>
            </div>
          </div>
        </section>}
      </main>
      <LandingFooter settings={settings} signupLabel={signupLabel} home="/" />
    </LandingTheme>
  );
}
