import "../components/platform/platform-home.css";
import "../components/platform/landing/mock.css";
import "../components/platform/landing/landing.css";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { createClient } from "@/lib/supabase/server";
import { loadServicePlans, planNoteFor, type PlanFeature } from "@/lib/merchant-plans";
import { LandingNavigation, LandingTheme } from "@/components/platform/landing-interactions";
import LandingAnnouncement from "@/components/platform/landing-announcement";
import { faqs as standardFaqs, signupHref, signupLabelFor } from "@/components/platform/landing-content";
import { Icon } from "@/components/platform/landing-icons";
import { Closing, Questions, Steps } from "@/components/platform/landing/closing";
import Features, { DayNumbers } from "@/components/platform/landing/features";
import LandingHero from "@/components/platform/landing/hero";
import CosmicSky from "@/components/platform/landing/cosmic-sky";
import OrderStory from "@/components/platform/landing/order-story";
import ProductDemo from "@/components/platform/landing/product-demo";
import ShopVideos from "@/components/platform/landing/shop-videos";
import Solution from "@/components/platform/landing/solution";
import { announcementColumns, homepageFaqs, type PlatformAnnouncement } from "@/lib/platform-content";
import { getAppOrigin } from "@/lib/app-origin";
import { platformPageMetadata } from "@/lib/seo/platform-page";
import {
  faqData, jsonLdText, landingDescription, landingTitle, organizationData, softwareData, websiteData,
} from "@/lib/seo/structured-data";
import LandingPlans, { planCards } from "@/components/platform/landing-plans";
import LandingFooter, { Brand, platformSupportHref } from "@/components/platform/landing-footer";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const { settings } = await getPlatformSettings();
  // The description set in /admin/settings wins; this one is for the empty field.
  return platformPageMetadata("/", landingTitle, settings?.description || landingDescription);
}

export default async function HomePage() {
  await connection();
  const supabase = await createClient();
  const [{ settings }, origin, catalog, faqResult, announcementResult] = await Promise.all([
    getPlatformSettings(),
    getAppOrigin(),
    loadServicePlans(supabase, { onSale: true }),
    supabase.from("platform_faqs").select("question, answer").eq("is_published", true).order("sort_order").order("created_at").order("id"),
    supabase.from("platform_announcement").select(announcementColumns).eq("is_enabled", true).maybeSingle(),
  ]);
  const announcement = announcementResult.data as PlatformAnnouncement | null;
  const current = settings ?? defaultPlatformSettings;
  const plans = catalog.plans;
  const trialDays = Math.max(0, ...plans.map((plan) => plan.trial_days));
  const signupLabel = signupLabelFor(plans);
  const planNote = (feature: PlanFeature) => planNoteFor(plans, feature);
  const pricing = planCards(plans, Boolean(catalog.error));
  const supportHref = platformSupportHref(current);
  const publishedFaqs = homepageFaqs(faqResult.data ?? [], trialDays);
  const normalizeQuestion = (question: string) => question.trim().toLocaleLowerCase("vi").replace(/[?!.]+$/, "");
  const publishedQuestions = new Set(publishedFaqs.map(({ question }) => normalizeQuestion(question)));
  const faqs = [...publishedFaqs, ...standardFaqs, {
    question: "Tôi có thể liên hệ hỗ trợ bằng cách nào?",
    answer: "Chọn Liên hệ hỗ trợ ở cuối trang để mở kênh hỗ trợ GrowDesk.",
  }].filter(({ question }, index) => index < publishedFaqs.length || !publishedQuestions.has(normalizeQuestion(question)));
  const structuredData = jsonLdText([
    organizationData({
      name: current.platform_name, origin, logo: current.logo_url, email: current.contact_email, phone: current.support_phone,
      profiles: [current.facebook_url, current.tiktok_url],
    }),
    websiteData(current.platform_name, origin),
    softwareData(current.platform_name, origin, plans),
    faqData(faqs),
  ]);

  return (
    <LandingTheme motion>
      {origin && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData }} />}
      <a className="gd-skip" href="#noi-dung">Đến nội dung chính</a>
      {announcement && <LandingAnnouncement message={announcement.message} tone={announcement.tone}
        linkUrl={announcement.link_url} linkLabel={announcement.link_label} version={announcement.updated_at} />}
      <LandingNavigation><Brand name={current.platform_name} logo={current.logo_url} /></LandingNavigation>
      <CosmicSky />
      <div className="ld-comet" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} />)}<b /></div>
      <main id="noi-dung">
        <LandingHero signupLabel={signupLabel} />
        <OrderStory />
        <ShopVideos />
        <Solution />
        <Features planNote={planNote} />
        <DayNumbers planNote={planNote} />

        <section id="san-pham" className="ld-product" aria-labelledby="ld-product-title">
          <div className="landing-container">
            <h2 id="ld-product-title" data-lines>Thử làm chủ quán <span className="ld-accent">một phút.</span></h2>
            <p className="ld-product-lead" data-reveal>Bấm vào menu, xác nhận đơn, xem kho. Đây là bản mô phỏng, không lưu gì cả.</p>
            <div className="ld-desk" data-rise><ProductDemo /></div>
          </div>
        </section>

        <Steps />

        <section id="bang-gia" className="ld-pricing" aria-labelledby="ld-pricing-title">
          <div className="landing-container">
            <div className="ld-pricing-head">
              <h2 id="ld-pricing-title" data-lines>Chọn gói <span className="ld-accent">phù hợp với quán.</span></h2>
              <p data-reveal>{catalog.error ? "Mức giá tham khảo. Xem giá và quyền lợi hiện hành ở bước chọn gói." : "Giá và quyền lợi của các gói đang mở đăng ký."}</p>
            </div>
            {pricing.length ? <LandingPlans cards={pricing} /> : <p className="gd-empty">Bảng giá đang được cập nhật. Bạn có thể <Link href={signupHref}>tạo tài khoản</Link> và chọn gói sau.</p>}
            <p className="gd-section-more"><Link href="/bang-gia">So sánh chi tiết các gói<Icon name="arrow" size={17} /></Link></p>
          </div>
        </section>

        <Questions faqs={faqs} />
        <Closing signupLabel={signupLabel} supportHref={supportHref} />
      </main>

      <LandingFooter settings={current} signupLabel={signupLabel} hasMarketplace={pricing.some((plan) => plan.marketplace)} />
    </LandingTheme>
  );
}
