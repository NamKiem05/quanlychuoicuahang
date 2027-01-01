import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { featureGroups } from "@/components/platform/feature-catalogue";
import { signupHref, signupLabelFor } from "@/components/platform/landing-content";
import LandingPageFrame from "@/components/platform/landing-page-frame";
import { Icon } from "@/components/platform/landing-icons";
import { AppFrame, OverviewScreen } from "@/components/platform/landing/mock-screens";
import { getAppOrigin } from "@/lib/app-origin";
import { loadServicePlans, planNoteFor } from "@/lib/merchant-plans";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { platformPageMetadata } from "@/lib/seo/platform-page";
import { breadcrumbData, organizationData, softwareData } from "@/lib/seo/structured-data";
import { createClient } from "@/lib/supabase/server";

const path = "/tinh-nang";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return platformPageMetadata(path, "Tính năng quản lý quán ăn",
    "Website đặt món, gọi món bằng mã QR, màn hình bếp, thực đơn, chuyển khoản QR, báo cáo cuối ngày, kho và lợi nhuận: các tính năng của GrowDesk cho quán ăn.");
}

export default async function FeaturesPage() {
  await connection();
  const supabase = await createClient();
  const [{ settings }, origin, { plans }] = await Promise.all([
    getPlatformSettings(), getAppOrigin(), loadServicePlans(supabase, { onSale: true }),
  ]);
  const current = settings ?? defaultPlatformSettings;
  const signupLabel = signupLabelFor(plans);

  return (
    <LandingPageFrame page={path} settings={current} signupLabel={signupLabel} closing="Đưa thực đơn của quán lên mạng hôm nay."
      structuredData={origin ? [
        organizationData({ name: current.platform_name, origin, logo: current.logo_url, email: current.contact_email, phone: current.support_phone }),
        { ...softwareData(current.platform_name, origin, plans), featureList: featureGroups.flatMap((group) => group.features.map(({ name }) => name)) },
        breadcrumbData(origin, "Tính năng", path),
      ] : []}>
      <section className="gd-page-hero">
        <div className="landing-container gd-page-hero-inner">
          <div>
            <h1>Tính năng của <span className="ld-accent">GrowDesk</span></h1>
            <p>Những việc một quán ăn làm mỗi ngày, từ nhận đơn, báo bếp, thu tiền đến xem lãi lỗ, làm trong một trang quản lý.</p>
            <div className="gd-actions">
              <Link className="gd-button gd-button--primary" href={signupHref}>{signupLabel}<Icon name="arrow" size={17} /></Link>
              <Link className="gd-button gd-button--outline" href="/bang-gia">Xem bảng giá</Link>
            </div>
          </div>
          <figure className="gd-page-screen" aria-label="Bảng điều khiển GrowDesk với dữ liệu minh họa"><div className="mk-fit" aria-hidden="true"><AppFrame view={0}><OverviewScreen /></AppFrame></div></figure>
        </div>
      </section>
      <div className="landing-container gd-catalogue">
        {featureGroups.map(({ id, icon, title, intro, features }) => (
          <section id={id} key={id} aria-labelledby={`${id}-title`}>
            <div className="gd-catalogue-head">
              <Icon name={icon} size={30} />
              <h2 id={`${id}-title`}>{title}</h2>
              <p>{intro}</p>
            </div>
            <dl>
              {features.map(({ name, description, plan }) => {
                const note = planNoteFor(plans, plan);
                return <div key={name}>
                  <dt>{name}{note && <span className="gd-plan-note">{note}</span>}</dt>
                  <dd>{description}</dd>
                </div>;
              })}
            </dl>
          </section>
        ))}
      </div>
    </LandingPageFrame>
  );
}
