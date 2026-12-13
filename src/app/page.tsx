import "../components/platform/platform-home.css";
import type { Metadata } from "next";
import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { createClient } from "@/lib/supabase/server";
import { formatPlanAmount, loadServicePlans, monthlyPrice, planLines, planPeriodLabel } from "@/lib/merchant-plans";
import { LandingNavigation, LandingTheme, ProductShowcase } from "@/components/platform/landing-interactions";
import LandingAnnouncement from "@/components/platform/landing-announcement";
import { faqs as standardFaqs, features, signupHref } from "@/components/platform/landing-content";
import { DashboardPreview, Icon, type IconName } from "@/components/platform/landing-preview";
import { announcementColumns, homepageFaqs, type PlatformAnnouncement } from "@/lib/platform-content";
import { getAppOrigin } from "@/lib/app-origin";
import { legalPublicSlugs } from "@/lib/legal/documents";

const referencePlans = [
  { name: "Cơ bản", amount: 99_000, lines: ["Quản lý đơn hàng", "Quản lý sản phẩm và thực đơn", "Theo dõi hoạt động cơ bản"], featured: false },
  { name: "Nâng cao", amount: 199_000, lines: ["Tất cả tính năng gói Cơ bản", "Đầy đủ chức năng quản lý", "Công cụ hỗ trợ vận hành nâng cao"], featured: true },
  { name: "Marketplace", amount: 299_000, lines: ["Tất cả tính năng gói Nâng cao", "Đăng ký tham gia Marketplace GrowDesk theo chính sách nền tảng"], featured: false },
];

const benefits: [IconName, string][] = [
  ["store", "Quản lý tập trung"], ["devices", "Dùng trên nhiều thiết bị"], ["sync", "Dữ liệu đồng bộ"],
  ["check", "Dễ làm quen"], ["grow", "Linh hoạt khi mở rộng"],
];

const challenges = [
  ["Nhập và kiểm tra đơn hàng thủ công", "Tiếp nhận và xử lý đơn trong một hệ thống"],
  ["Khó tổng hợp doanh thu cuối ngày", "Theo dõi doanh thu và tình hình bán hàng"],
  ["Thực đơn và giá dễ lệch giữa các kênh", "Cập nhật món, danh mục và giá bán tập trung"],
  ["Khó xây dựng thương hiệu trực tuyến", "Tạo website bán hàng mang thương hiệu riêng"],
  ["Dữ liệu nằm rải rác ở nhiều nơi", "Xem hoạt động của cửa hàng trong một bảng điều khiển"],
];

const steps = [
  { title: "Đăng ký tài khoản", description: "Tạo tài khoản GrowDesk với vài thông tin cơ bản.", icon: "account" },
  { title: "Tạo cửa hàng", description: "Thiết lập thông tin cửa hàng, logo và hình ảnh thương hiệu.", icon: "store" },
  { title: "Đăng sản phẩm", description: "Thêm món, đặt giá, viết mô tả và tải ảnh sản phẩm.", icon: "box" },
  { title: "Bắt đầu nhận đơn", description: "Chia sẻ website để khách có thể đặt đơn hàng đầu tiên.", icon: "orders" },
] as const;

const testimonials = [
  { name: "Minh An", avatar: "/landing/avatar-minh-an.webp", role: "Chủ quán ăn", quote: "Tôi muốn xem đơn mới và tình trạng từng đơn ngay trong ca bán. Có một chỗ riêng cho việc đó giúp tôi hình dung cách cả quán cùng theo dõi đơn." },
  { name: "Thu Hà", avatar: "/landing/avatar-thu-ha.webp", role: "Chủ quán cà phê", quote: "Tôi có thể gửi đường dẫn thực đơn cho khách. Khi quán đổi giá hoặc thêm món, tôi cập nhật thực đơn ở chỗ khách vẫn thường xem." },
];

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const [{ settings }, origin] = await Promise.all([getPlatformSettings(), getAppOrigin()]);
  const current = settings ?? defaultPlatformSettings;
  const title = `${current.platform_name} | Quản lý cửa hàng và tạo website bán hàng`;
  const description = current.description || defaultPlatformSettings.description;
  const canonical = origin ? `${origin}/` : undefined;
  return { title, description, alternates: { canonical }, openGraph: { title, description, url: canonical, type: "website", locale: "vi_VN" } };
}

function Brand({ name, logo }: { name: string; logo: string | null }) {
  return <Link className="gd-brand" href="/" aria-label={name}>
    {logo
      ? <Image src={logo} width={160} height={52} alt={name} unoptimized />
      : <><span><Icon name="grow" size={22} /></span>{name}</>}
  </Link>;
}

const socialGlyphs = {
  facebook: "M14 8.5V6.8c0-.8.5-1.3 1.4-1.3H17V2.2A21 21 0 0 0 14.6 2C12.1 2 10.5 3.5 10.5 6.3v2.2H8v3.4h2.5V22H14V11.9h2.7l.4-3.4H14z",
  tiktok: "M16.6 2h-3.3v13.2a2.8 2.8 0 1 1-2-2.7V9.1a6.1 6.1 0 1 0 5.3 6.1V8.6a7.4 7.4 0 0 0 4.3 1.4V6.7a4.3 4.3 0 0 1-4.3-4.3V2z",
};

/** Zalo opens a chat by phone number: zalo.me/0xxxxxxxxx. Only Vietnamese numbers have a Zalo link. */
function zaloHref(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("84") && digits.length === 11 ? `0${digits.slice(2)}` : digits;
  return /^0\d{9}$/.test(local) ? `https://zalo.me/${local}` : null;
}

/** GrowDesk social accounts set in /admin/settings; nothing renders until one is filled in. */
function FooterSocial({ facebook, tiktok, phone, name }: { facebook: string | null; tiktok: string | null; phone: string; name: string }) {
  const zalo = zaloHref(phone);
  const links = [
    zalo && { key: "zalo" as const, href: zalo, label: `Nhắn Zalo cho ${name}` },
    facebook && { key: "facebook" as const, href: facebook, label: `${name} trên Facebook` },
    tiktok && { key: "tiktok" as const, href: tiktok, label: `${name} trên TikTok` },
  ].filter((link) => !!link);
  if (!links.length) return null;
  return (
    <div className="gd-footer-social">
      {links.map((link) => (
        <a key={link.key} href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label} title={link.label}>
          {link.key === "zalo"
            ? <span className="gd-footer-zalo" aria-hidden="true">Zalo</span>
            : <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={socialGlyphs[link.key]} /></svg>}
        </a>
      ))}
    </div>
  );
}

function FooterLinks({ title, links }: { title: string; links: { label: string; href: string; icon: IconName }[] }) {
  return <nav aria-label={title}>
    <h3>{title}</h3>
    <ul>{links.map(({ label, href, icon }) => <li key={label}>
      <Link className="gd-footer-link" href={href} prefetch={false}><Icon name={icon} size={19} />{label}</Link>
    </li>)}</ul>
  </nav>;
}

function DeviceShowcase() {
  const alt = "Bảng điều khiển GrowDesk trên laptop, máy tính bảng và điện thoại đặt trên bàn làm việc";
  const { props: desktop } = getImageProps({
    src: "/landing/device-scene.webp", alt, width: 1827, height: 861, sizes: "100vw",
  });
  const { props: mobile } = getImageProps({
    src: "/landing/device-scene-mobile.webp", alt, width: 1000, height: 520, sizes: "100vw",
  });

  return <section id="da-thiet-bi" className="gd-device-section" aria-labelledby="gd-device-title">
    <div className="gd-device-copy" data-landing-reveal data-reveal-from="left">
      <h2 id="gd-device-title">Quản lý kinh doanh mọi lúc, mọi nơi.</h2>
      <p>Xem đơn mới trên điện thoại, cập nhật thực đơn bằng máy tính bảng hoặc xem báo cáo trên máy tính.</p>
      <ul className="gd-device-labels">{["Máy tính", "Máy tính bảng", "Điện thoại"].map((label) => <li key={label}><Icon name="check" size={16} />{label}</li>)}</ul>
    </div>
    <picture className="gd-devices">
      <source media="(min-width: 1051px)" srcSet={desktop.srcSet} sizes={desktop.sizes} width={1827} height={861} />
      <img {...mobile} alt={alt} />
    </picture>
  </section>;
}

export default async function HomePage() {
  await connection();
  const supabase = await createClient();
  const [{ settings }, catalog, faqResult, announcementResult] = await Promise.all([
    getPlatformSettings(),
    loadServicePlans(supabase, { onSale: true }),
    supabase.from("platform_faqs").select("question, answer").eq("is_published", true).order("sort_order").order("created_at").order("id"),
    supabase.from("platform_announcement").select(announcementColumns).eq("is_enabled", true).maybeSingle(),
  ]);
  const announcement = announcementResult.data as PlatformAnnouncement | null;
  const current = settings ?? defaultPlatformSettings;
  const plans = catalog.plans;
  const featuredCode = plans.find((plan) => plan.code === "plus")?.code ?? (plans.length > 1
    ? [...plans].sort((a, b) => b.features.length - a.features.length || monthlyPrice(b) - monthlyPrice(a))[0].code
    : undefined);
  const trialDays = Math.max(0, ...plans.map((plan) => plan.trial_days));
  const signupLabel = trialDays > 0 ? "Đăng ký dùng thử" : "Đăng ký ngay";
  const marketplace = plans.find((plan) => plan.code === "marketplace");
  const pricing = plans.length ? plans.map((plan) => ({
    name: plan.name,
    amount: plan.price_vnd,
    period: plan.billing_months,
    lines: planLines(plan),
    description: plan.description,
    trial: plan.trial_days,
    featured: plan.code === featuredCode,
    href: `${signupHref}&plan=${encodeURIComponent(plan.code)}`,
    marketplace: plan === marketplace,
  })) : catalog.error ? referencePlans.map((plan) => ({
    ...plan, period: 1, description: null, trial: 0, href: signupHref, marketplace: plan.name === "Marketplace",
  })) : [];
  const supportHref = current.contact_email ? `mailto:${current.contact_email}` : current.support_phone ? `tel:${current.support_phone}` : "/dashboard/tickets";
  const publishedFaqs = homepageFaqs(faqResult.data ?? [], trialDays);
  const normalizeQuestion = (question: string) => question.trim().toLocaleLowerCase("vi").replace(/[?!.]+$/, "");
  const publishedQuestions = new Set(publishedFaqs.map(({ question }) => normalizeQuestion(question)));
  const faqs = [...publishedFaqs, ...standardFaqs, {
    question: "Tôi có thể liên hệ hỗ trợ bằng cách nào?",
    answer: "Chọn Liên hệ hỗ trợ ở cuối trang để mở kênh hỗ trợ GrowDesk.",
  }].filter(({ question }, index) => index < publishedFaqs.length || !publishedQuestions.has(normalizeQuestion(question)));

  return (
    <LandingTheme>
      <a className="gd-skip" href="#noi-dung">Đến nội dung chính</a>
      {announcement && <LandingAnnouncement message={announcement.message} tone={announcement.tone}
        linkUrl={announcement.link_url} linkLabel={announcement.link_label} version={announcement.updated_at} />}
      <LandingNavigation signupLabel={signupLabel}><Brand name={current.platform_name} logo={current.logo_url} /></LandingNavigation>
      <main id="noi-dung">
        <section className="gd-hero">
          <div className="landing-container gd-hero-inner">
            <div className="gd-hero-copy">
              <p className="gd-badge"><Icon name="spark" size={15} />Nền tảng quản lý kinh doanh thông minh</p>
              <h1>Quản lý cửa hàng dễ dàng. <span>Phát triển kinh doanh không giới hạn.</span></h1>
              <p className="gd-hero-lead">GrowDesk giúp bạn quản lý cửa hàng, thực đơn, đơn hàng và xây dựng website bán hàng chuyên nghiệp trên một nền tảng duy nhất.</p>
              <div className="gd-actions">
                <Link id="bat-dau" className="gd-button gd-button--primary" href={signupHref}>{signupLabel}<Icon name="arrow" size={17} /></Link>
                <a className="gd-button gd-button--outline" href="#san-pham"><Icon name="play" size={17} />Xem bản demo</a>
              </div>
              <ul className="gd-hero-perks">{["Dễ sử dụng", "Quản lý tập trung", "Phát triển linh hoạt"].map((label) => <li key={label}><Icon name="check" size={15} />{label}</li>)}</ul>
            </div>
            <figure className="gd-hero-art" aria-label="Bảng điều khiển GrowDesk với dữ liệu demo">
              <div className="gd-hero-pedestal" aria-hidden="true" />
              <div className="gd-hero-screen"><DashboardPreview variant="hero" /></div>
              <div className="gd-hero-tiles" aria-hidden="true">
                <span><Icon name="store" size={32} /></span>
                <span><Icon name="chart" size={32} /></span>
                <span><Icon name="cart" size={33} /></span>
              </div>
              <figcaption className="gd-float"><span><Icon name="orders" size={19} /></span><div><strong>Đơn hàng mới</strong><small>#2048 · Phở bò</small></div></figcaption>
            </figure>
          </div>
        </section>
        <section id="giai-phap" className="gd-solutions" aria-labelledby="gd-solutions-title">
          <div className="landing-container">
            <ul className="gd-trust" aria-label="Lợi ích của GrowDesk">
              {benefits.map(([icon, label]) => <li key={label}><Icon name={icon} size={24} />{label}</li>)}
            </ul>
            <div className="gd-solutions-intro" data-landing-reveal>
              <span className="gd-solutions-tile gd-solutions-tile--orders" aria-hidden="true"><Icon name="orders" size={62} /></span>
              <h2 id="gd-solutions-title">Đừng để việc quản lý cản trở sự <span>phát triển của bạn.</span></h2>
              <p>Từ cập nhật thực đơn đến nhận đơn và xem doanh thu, mọi việc đều có chỗ trong <strong>GrowDesk</strong>.</p>
              <span className="gd-solutions-tile gd-solutions-tile--chart" aria-hidden="true"><Icon name="chart" size={62} /></span>
            </div>
            <div className="gd-comparison">
              <article data-landing-reveal data-reveal-from="left">
                <h3><span className="gd-comparison-icon"><Icon name="clock" size={26} /></span>Những việc dễ tốn thời gian</h3>
                <ul>{challenges.map(([problem]) => <li key={problem}><span><Icon name="close" size={17} /></span>{problem}</li>)}</ul>
              </article>
              <article data-landing-reveal data-reveal-from="right">
                <h3><span className="gd-comparison-icon"><Icon name="bolt" size={26} /></span><span>Giải pháp <strong>GrowDesk</strong></span></h3>
                <ul>{challenges.map(([, solution]) => <li key={solution}><span><Icon name="check" size={17} /></span>{solution}</li>)}</ul>
              </article>
            </div>
          </div>
        </section>

        <section id="tinh-nang" className="gd-feature-section" aria-labelledby="gd-features-title">
          <div className="landing-container gd-section">
            <div className="gd-heading gd-feature-heading" data-landing-reveal>
              <h2 id="gd-features-title">Mọi công cụ cần thiết <br className="gd-feature-heading-break" />để <span>vận hành cửa hàng</span></h2>
              <p>Quản lý đơn, đưa thực đơn lên mạng và bán hàng trên website của bạn.</p>
            </div>
            <div className="gd-features">
              {features.map(({ title, description, icon, sample, href }) => <article key={title} className={`gd-feature gd-feature--${icon}`} data-landing-reveal>
                <div className="gd-feature-top">
                  <span className="gd-feature-icon"><Icon name={icon === "menu" ? "cloche" : icon} size={34} /></span>
                  <Link className="gd-feature-link" href={href} prefetch={false} aria-label={`Mở tính năng ${title} trong trang quản trị`}><Icon name="arrow" size={21} /></Link>
                </div>
                <h3>{title}</h3><p>{description}</p>
                <div className="gd-feature-sample" aria-hidden="true">
                  <div><Icon name={icon} size={18} /><strong>{sample[0]}</strong></div>
                  {sample.slice(1).map((row) => <span key={row}>{row}</span>)}
                </div>
              </article>)}
            </div>
          </div>
        </section>

        <section id="san-pham" className="gd-showcase" aria-labelledby="gd-showcase-title">
          <div className="landing-container gd-section">
            <div className="gd-heading gd-showcase-heading" data-landing-reveal>
              <h2 id="gd-showcase-title">Xem cửa hàng của bạn <br className="gd-showcase-break" />trên <span>GrowDesk</span></h2>
              <p>Khám phá từng khu vực trong bảng điều khiển với dữ liệu minh họa.</p>
            </div>
            <ProductShowcase />
          </div>
        </section>

        <DeviceShowcase />

        <section id="cach-hoat-dong" className="gd-workflow" aria-labelledby="gd-workflow-title">
          <div className="landing-container gd-section">
            <div className="gd-heading gd-workflow-heading" data-landing-reveal>
              <h2 id="gd-workflow-title">Từ đăng ký đến <span>đơn hàng đầu tiên</span></h2>
              <p>Bắt đầu bán hàng trên GrowDesk chỉ với <strong>4 bước đơn giản.</strong></p>
            </div>
            <ol className="gd-steps" role="list">
              {steps.map(({ title, description, icon }, index) => <li className="gd-step" key={title} data-landing-reveal>
                <span className="gd-step-number" aria-hidden="true">{index + 1}</span>
                <div className="gd-step-art" aria-hidden="true">
                  <span className="gd-step-illustration"><Icon name={icon} size={56} /></span>
                  {icon !== "store" && <span className="gd-step-mark"><Icon name={icon === "orders" ? "check" : "plus"} size={21} /></span>}
                </div>
                <h3>{title}</h3><p>{description}</p>
                {index < steps.length - 1 && <span className="gd-step-next" aria-hidden="true"><Icon name="chevron" size={19} /></span>}
              </li>)}
            </ol>
          </div>
        </section>

        <section id="bang-gia" className="gd-pricing-section" aria-labelledby="gd-pricing-title">
          <div className="landing-container gd-section">
            <div className="gd-heading gd-pricing-heading" data-landing-reveal>
              <h2 id="gd-pricing-title">Chọn gói phù hợp với cửa hàng</h2>
              <p>{catalog.error ? "Mức giá tham khảo. Xem giá và quyền lợi hiện hành ở bước chọn gói." : "So sánh giá và quyền lợi của các gói đang mở đăng ký."}</p>
            </div>
            {pricing.length ? <div className="gd-pricing-stage">
              <div className="gd-pricing-ornament gd-pricing-ornament--store" aria-hidden="true"><span><Icon name="store" size={48} /></span></div>
              <div className="gd-pricing-ornament gd-pricing-ornament--chart" aria-hidden="true"><span><Icon name="chart" size={48} /></span></div>
              <div className="gd-pricing" data-count={pricing.length}>
                {pricing.map((plan) => (
                  <article className="gd-plan" id={plan.marketplace ? "marketplace" : undefined} data-featured={plan.featured} data-landing-reveal key={plan.href === signupHref ? plan.name : plan.href}>
                    {plan.featured && <span className="gd-plan-tag"><Icon name="crown" size={16} />Gói nổi bật</span>}
                    <div className="gd-plan-head">
                      <span className="gd-plan-icon"><Icon name={plan.featured ? "crown" : plan.marketplace ? "web" : "store"} size={29} /></span>
                      <div><h3>{plan.name}</h3>{plan.description && <p>{plan.description}</p>}</div>
                    </div>
                    <p className="gd-price"><strong>{formatPlanAmount(plan.amount)}</strong> <span>{planPeriodLabel(plan.period)}</span></p>
                    {plan.trial > 0 && <p className="gd-trial">Dùng thử miễn phí {plan.trial} ngày</p>}
                    {plan.lines.length > 0 && <ul>{plan.lines.map((line, index) => <li key={`${index}-${line}`}><Icon name="check" size={19} />{line}</li>)}</ul>}
                    <Link className={`gd-button gd-button--${plan.featured ? "primary" : "outline"}`} href={plan.href}>Đăng ký ngay<Icon name="arrow" size={19} /></Link>
                  </article>
                ))}
              </div>
            </div> : <p className="gd-empty">Bảng giá đang được cập nhật. Bạn có thể <Link href={signupHref}>tạo tài khoản</Link> và chọn gói sau.</p>}
          </div>
        </section>

        <section id="khach-hang" className="gd-testimonial-section" aria-labelledby="gd-testimonial-title">
          <div className="landing-container gd-section">
            <div className="gd-heading gd-testimonial-heading" data-landing-reveal>
              <span className="gd-testimonial-ornament gd-testimonial-ornament--store" aria-hidden="true"><span><Icon name="store" size={55} /></span></span>
              <h2 id="gd-testimonial-title">GrowDesk trong <br className="gd-testimonial-break" />một <span>ca bán hàng</span></h2>
              <p>Tình huống minh họa với nhân vật và lời nhận xét giả định.</p>
              <span className="gd-testimonial-ornament gd-testimonial-ornament--orders" aria-hidden="true"><span><Icon name="orders" size={55} /></span></span>
            </div>
            <div className="gd-testimonials">{testimonials.map(({ name, avatar, role, quote }) => <figure key={name} data-landing-reveal>
              <span className="gd-demo-tag"><Icon name="play" size={17} />Nội dung demo</span>
              <blockquote><span aria-hidden="true">“</span>{quote}<span aria-hidden="true">”</span></blockquote>
              <figcaption>
                <Image src={avatar} width={112} height={112} sizes="(max-width: 640px) 48px, 72px" alt="" />
                <div><strong>{name}</strong><small>{role}</small></div>
                <span className="gd-demo-stars" role="img" aria-label="Đánh giá minh họa 5 sao">{Array.from({ length: 5 }, (_, index) => <Icon key={index} name="star" size={18} />)}</span>
              </figcaption>
            </figure>)}</div>
          </div>
        </section>

        <div className="gd-support-area">
          <section id="cau-hoi" className="landing-container gd-section gd-faq" aria-labelledby="gd-faq-title">
            <div className="gd-faq-intro" data-landing-reveal>
              <h2 id="gd-faq-title">Câu hỏi <span>thường gặp</span></h2>
              <p>Thông tin dành cho chủ cửa hàng trước khi bắt đầu sử dụng GrowDesk.</p>
              <Image className="gd-faq-art" src="/landing/support-illustration.webp" width={356} height={358}
                sizes="(max-width: 760px) 155px, 320px" alt="" />
            </div>
            <div className="gd-questions" data-landing-reveal>
              {faqs.map(({ question, answer }, index) => <details key={`${index}-${question}`} name="growdesk-faq">
                <summary><span className="gd-question-icon"><Icon name="help" size={19} /></span><span>{question}</span><span className="gd-question-toggle" aria-hidden="true" /></summary>
                <p>{answer}</p>
              </details>)}
            </div>
          </section>

          <section id="lien-he" className="landing-container gd-contact" aria-labelledby="gd-contact-title">
            <div className="gd-contact-inner" data-landing-reveal data-reveal-from="scale">
              <Image className="gd-contact-art" src="/landing/signup-illustration.webp" width={410} height={321}
                sizes="(max-width: 760px) 255px, 370px" alt="" />
              <div className="gd-contact-copy">
                <h2 id="gd-contact-title">Bắt đầu phát triển kinh doanh cùng <span>GrowDesk</span> ngay hôm nay.</h2>
                <p>Một nền tảng, nhiều giải pháp. Đơn giản hóa quản lý và mở rộng cơ hội kinh doanh của bạn.</p>
                <div className="gd-actions">
                  <Link className="gd-button gd-button--primary" href={signupHref}>{signupLabel}<Icon name="arrow" size={17} /></Link>
                  <a className="gd-button gd-button--outline" href={supportHref}><Icon name="headset" size={19} />Liên hệ tư vấn</a>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer id="chan-trang" className="gd-footer">
        <div className="landing-container gd-footer-grid">
          <div className="gd-footer-brand">
            <Brand name={current.platform_name} logo={current.logo_url} />
            <p>{current.description || defaultPlatformSettings.description}</p>
          </div>
          <FooterLinks title="Sản phẩm" links={[
            { label: "Tổng quan", href: "#san-pham", icon: "web" },
            { label: "Tính năng", href: "#tinh-nang", icon: "overview" },
            { label: "Bảng giá", href: "#bang-gia", icon: "payment" },
            ...(pricing.some((plan) => plan.marketplace) ? [{ label: "Marketplace", href: "#marketplace", icon: "store" as const }] : []),
          ]} />
          <FooterLinks title="Hỗ trợ" links={[
            { label: "Hướng dẫn bắt đầu", href: "#cach-hoat-dong", icon: "menu" },
            { label: "Câu hỏi thường gặp", href: "#cau-hoi", icon: "help" },
            { label: "Liên hệ hỗ trợ", href: supportHref, icon: "headset" },
            { label: "Tra cứu đơn hàng", href: "/track-order", icon: "orders" },
          ]} />
          <FooterLinks title="Về chúng tôi" links={[
            { label: "Giới thiệu GrowDesk", href: "#giai-phap", icon: "store" },
            { label: "Chính sách bảo mật", href: `/phap-ly/${legalPublicSlugs.privacy_policy}`, icon: "shield" },
            { label: "Điều khoản sử dụng", href: `/phap-ly/${legalPublicSlugs.terms_of_service}`, icon: "menu" },
            { label: "Chính sách thanh toán", href: `/phap-ly/${legalPublicSlugs.payment_policy}`, icon: "payment" },
            { label: "Tất cả văn bản pháp lý", href: "/phap-ly", icon: "orders" },
          ]} />
          <nav className="gd-footer-contact" aria-label="Liên hệ">
            <h3>Liên hệ</h3>
            <ul>
              {current.contact_email && <li><a className="gd-footer-link" href={`mailto:${current.contact_email}`}><Icon name="mail" size={19} />{current.contact_email}</a></li>}
              {current.support_phone && <li><a className="gd-footer-link" href={`tel:${current.support_phone}`}><Icon name="headset" size={19} />{current.support_phone}</a></li>}
              {!current.contact_email && !current.support_phone && <li><Link className="gd-footer-link" href={supportHref} prefetch={false}><Icon name="headset" size={19} />Liên hệ hỗ trợ</Link></li>}
            </ul>
            <FooterSocial facebook={current.facebook_url} tiktok={current.tiktok_url} phone={current.support_phone} name={current.platform_name} />
          </nav>
          <div className="gd-footer-start">
            <h3>Bắt đầu với GrowDesk</h3>
            <p>Tạo tài khoản để thiết lập cửa hàng và đăng thực đơn.</p>
            <Link className="gd-button gd-button--primary" href={signupHref}><Icon name="account" size={19} />{signupLabel}<Icon name="arrow" size={17} /></Link>
            <nav aria-label="Tài khoản">
              <Link href="/login">Đăng nhập</Link><Link href="/dashboard">Quản lý cửa hàng</Link><Link href="/forgot-password">Quên mật khẩu</Link>
            </nav>
          </div>
        </div>
        <div className="landing-container gd-footer-bottom">
          <small>© {new Date().getFullYear()} {current.platform_name}. Tất cả quyền được bảo lưu.</small>
          <div><span><Icon name="web" size={17} />Tiếng Việt</span><a href="#platform-home"><Icon name="up" size={17} />Lên đầu trang</a></div>
        </div>
      </footer>
    </LandingTheme>
  );
}
