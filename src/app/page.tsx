import "../components/platform/platform-home.css";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { connection } from "next/server";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { createClient } from "@/lib/supabase/server";
import { formatPlanAmount, loadServicePlans, monthlyPrice, planFeatureLabel, planPeriodLabel, type ServicePlan } from "@/lib/merchant-plans";
import { LandingPreviewTilt, LandingTheme, LandingThemeButton } from "@/components/platform/landing-interactions";

const signupHref = "/login?mode=signup";

const features = [
  { title: "Website bán hàng riêng", description: "Chọn mẫu giao diện, thêm logo và chia sẻ đường dẫn để khách đặt hàng trực tiếp.", icon: "M3 5h18v14H3zM3 9h18m-13 0v10" },
  { title: "Quản lý đơn hàng", description: "Xem đơn mới và cập nhật trạng thái từ lúc xác nhận đến khi giao hoặc hoàn tất.", icon: "M2 3h3l3 12h11l2-8H6m3 13h.01M18 20h.01" },
  { title: "Thống kê doanh thu", description: "Theo dõi doanh thu và tình hình bán hàng trong khu vực quản lý cửa hàng.", icon: "M4 20V10m6 10V4m6 16v-7m6 7H2" },
  { title: "Quản lý sản phẩm và tồn kho", description: "Cập nhật danh mục, giá, hình ảnh và số lượng tồn cho các sản phẩm cần theo dõi.", icon: "m3 8 9-5 9 5v8l-9 5-9-5zm0 0 9 5 9-5m-9 5v8" },
  { title: "Thanh toán và giao nhận", description: "Thiết lập chuyển khoản QR và phương thức giao hoặc nhận tại cửa hàng.", icon: "M2 5h20v14H2zm0 5h20" },
  { title: "Khuyến mãi và đánh giá", description: "Xem phản hồi của khách và tạo mã khuyến mãi với các gói có tính năng khuyến mãi.", icon: "M3 4h18v13H8l-5 4zM7 9h10m-10 4h6" },
];

const steps = [
  { title: "Chọn mẫu giao diện", description: "Sau khi đăng ký và chọn gói, chọn mẫu phù hợp với cửa hàng của bạn." },
  { title: "Tùy chỉnh theo thương hiệu", description: "Thêm logo, sản phẩm và thiết lập phương thức thanh toán, giao nhận." },
  { title: "Xuất bản và nhận đơn", description: "Chia sẻ link website cho khách và theo dõi đơn trong bảng điều khiển." },
];

const sampleStats = [
  { label: "Website đã được tạo", text: "10.000+", value: 10000, decimals: 0, suffix: "+" },
  { label: "Khách hàng hài lòng", text: "98%", value: 98, decimals: 0, suffix: "%" },
  { label: "Thời gian hoạt động", text: "99,9%", value: 99.9, decimals: 1, suffix: "%" },
  { label: "Mẫu giao diện có sẵn", text: "150+", value: 150, decimals: 0, suffix: "+" },
];

/** Frequently asked questions; the trial answer depends on the plans on sale. */
function faqItems(trialDays: number) {
  return [
    {
      question: "Nền tảng phù hợp với loại cửa hàng nào?",
      answer: "Hiện nền tảng dành cho quán ăn và quán đồ uống: thực đơn có ảnh, tùy chọn món (size, topping), giờ nhận đơn, giao hàng hoặc nhận tại quán.",
    },
    {
      question: "Tôi có cần biết thiết kế hay lập trình không?",
      answer: "Không. Bạn chọn mẫu giao diện và màu sắc, thêm logo và món ăn, rồi chia sẻ đường dẫn cho khách. Mọi thứ đều chỉnh trong trang quản lý.",
    },
    {
      question: "Có được dùng thử miễn phí không?",
      answer: trialDays > 0
        ? `Có. Mỗi tài khoản được dùng thử miễn phí tối đa ${trialDays} ngày với gói có ưu đãi dùng thử. Trước khi hết hạn, hệ thống sẽ nhắc bạn chọn gói.`
        : "Bạn có thể tạo tài khoản và thiết lập cửa hàng trước, rồi chọn gói khi sẵn sàng nhận đơn.",
    },
    {
      question: "Khách thanh toán thế nào? Tiền về đâu?",
      answer: "Khách trả tiền mặt khi nhận món hoặc chuyển khoản bằng mã QR. Tiền chuyển khoản về thẳng tài khoản ngân hàng của quán, nền tảng không giữ tiền. Khi kết nối SePay, đơn chuyển khoản được tự xác nhận.",
    },
    {
      question: "Khách có cần tạo tài khoản để đặt món không?",
      answer: "Không. Khách chỉ cần nhập tên, số điện thoại và email. Sau khi đặt, khách nhận mã đơn để tra cứu trạng thái bằng mã đơn và số điện thoại.",
    },
    {
      question: "Quán có giao hàng được không?",
      answer: "Có. Bạn bật giao hàng, đặt bán kính và phí giao; khách ngoài bán kính có thể chọn nhận tại quán. Bạn cũng đặt được giờ nhận đơn theo từng ngày, tối đa 3 khung giờ.",
    },
    {
      question: "Tôi đổi hoặc nâng cấp gói được không?",
      answer: "Được. Nâng cấp có hiệu lực ngay và bạn chỉ trả phần chênh lệch cho thời gian còn lại. Chuyển sang gói thấp hơn sẽ áp dụng từ kỳ tiếp theo.",
    },
    {
      question: "Hết hạn gói thì cửa hàng có bị xóa không?",
      answer: "Không. Cửa hàng chỉ tạm ngưng nhận đơn mới và các tính năng của gói bị khóa; thực đơn, đơn hàng và khách hàng vẫn được giữ nguyên. Gia hạn là hoạt động lại ngay.",
    },
  ];
}

/** Lines on a pricing card: the admin's highlights (or unlocked features), then any limits. */
function planLines(plan: ServicePlan) {
  const lines = plan.highlights.length ? [...plan.highlights] : plan.features.map(planFeatureLabel);
  if (plan.product_limit !== null) lines.push(`Tối đa ${plan.product_limit.toLocaleString("vi-VN")} món`);
  if (plan.staff_limit !== null) lines.push(plan.staff_limit === 0 ? "Chỉ chủ quán quản lý" : `Tối đa ${plan.staff_limit.toLocaleString("vi-VN")} nhân viên`);
  if (plan.monthly_order_limit !== null) lines.push(`Tối đa ${plan.monthly_order_limit.toLocaleString("vi-VN")} đơn mỗi tháng`);
  return lines;
}

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const { settings } = await getPlatformSettings();
  const current = settings ?? defaultPlatformSettings;
  return {
    title: `${current.platform_name} | Nền tảng bán hàng`,
    description: current.description || defaultPlatformSettings.description,
  };
}

function WebsitePreview() {
  return (
    <LandingPreviewTilt>
      <div className="landing-preview">
        <div className="landing-preview-top"><span /><span /><span /><small>tencuaban.vn</small></div>
        <div className="landing-preview-body">
          <div className="landing-preview-sidebar">
            {["Khối tiêu đề", "Sản phẩm", "Giới thiệu", "Liên hệ"].map((block) => <span key={block}>{block}</span>)}
          </div>
          <div className="landing-preview-content">
            <span className="landing-preview-title" />
            <div className="landing-preview-banner"><span /><span /><span /><span /></div>
            <div className="landing-preview-products"><span /><span /><span /></div>
          </div>
        </div>
      </div>
      <div className="landing-preview-published"><span>✓</span><div><strong>Đã xuất bản</strong><small>tencuaban.vn</small></div></div>
      <div className="landing-preview-palette"><strong>Màu thương hiệu</strong><div><span /><span /><span /><span /></div></div>
      <span className="landing-preview-orb" />
    </LandingPreviewTilt>
  );
}

export default async function HomePage() {
  await connection();
  const [{ settings }, catalog] = await Promise.all([
    getPlatformSettings(),
    // Plans on sale, as admins set them in /admin/plans (public read, no sign-in needed).
    createClient().then((supabase) => loadServicePlans(supabase, { onSale: true })),
  ]);
  const current = settings ?? defaultPlatformSettings;
  const plans = catalog.plans;
  // Highlight the plan that unlocks the most (ties: the pricier one).
  const featuredCode = plans.length > 1
    ? [...plans].sort((a, b) => b.features.length - a.features.length || monthlyPrice(b) - monthlyPrice(a))[0].code
    : undefined;
  const anyTrial = plans.some((plan) => plan.trial_days > 0);
  const faqs = faqItems(Math.max(0, ...plans.map((plan) => plan.trial_days)));

  return (
    <LandingTheme>
      <header className="landing-header">
        <div className="landing-container landing-header-inner">
          <Link className="landing-brand" href="/" aria-label={current.platform_name}>
            {current.logo_url
              ? <Image src={current.logo_url} width={180} height={72} alt={current.platform_name} unoptimized />
              : <><span aria-hidden="true" />{current.platform_name}</>}
          </Link>
          <nav aria-label="Điều hướng chính">
            <a href="#tinh-nang">Tính năng</a>
            <a href="#cach-hoat-dong">Cách hoạt động</a>
            <a href="#bang-gia">Bảng giá</a>
            <a href="#cau-hoi">Hỏi đáp</a>
          </nav>
          <div className="landing-header-actions">
            <LandingThemeButton />
            <Link className="landing-button landing-primary" href="/login">Đăng nhập</Link>
          </div>
        </div>
      </header>

      <main>
        <section className="landing-container landing-hero">
          <div className="landing-hero-copy">
            <span className="landing-label">Nền tảng tạo website bán hàng</span>
            <h1>Website của riêng bạn, <span>sẵn sàng bán hàng online.</span></h1>
            <p>Chọn mẫu, tùy chỉnh theo thương hiệu và quản lý sản phẩm, đơn hàng, doanh thu ngay trên một nền tảng.</p>
            <div className="landing-actions">
              <Link id="bat-dau" className="landing-button landing-primary" href={signupHref}>Tạo gian hàng</Link>
              <a className="landing-button" href="#cach-hoat-dong">Xem cách hoạt động</a>
            </div>
            <Link className="landing-text-link" href="/demo">Thử dashboard mẫu →</Link>
          </div>
          <WebsitePreview />
          <div className="landing-stats" data-landing-reveal>
            <dl className="landing-highlights">
              {sampleStats.map(({ label, text, value, decimals, suffix }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <span className="sr-only">{text}</span>
                    <span aria-hidden="true" data-landing-stat={value} data-decimals={decimals} data-suffix={suffix}>{text}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="tinh-nang" className="landing-panel">
          <div className="landing-container landing-section">
            <div className="landing-heading">
              <h2 data-landing-reveal>Mọi thứ cửa hàng cần để bán hàng online</h2>
              <p>Thiết kế website và quản lý việc bán hàng trong cùng một bảng điều khiển.</p>
            </div>
            <div className="landing-grid">
              {features.map(({ title, description, icon }) => (
                <article className="landing-card" data-landing-reveal key={title}>
                  <span className="landing-icon">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
                  </span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="cach-hoat-dong">
          <div className="landing-container landing-section">
            <div className="landing-heading">
              <h2 data-landing-reveal>Ba bước để có website</h2>
            </div>
            <ol className="landing-grid landing-step-list">
              {steps.map(({ title, description }, index) => (
                <li className="landing-card landing-step" data-landing-reveal key={title}>
                  <span className="landing-step-number" aria-hidden="true">0{index + 1}</span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="bang-gia" className="landing-panel">
          <div className="landing-container landing-section">
            <div className="landing-heading">
              <h2 data-landing-reveal>Bảng giá linh hoạt</h2>
              <p>{anyTrial ? "Dùng thử miễn phí, nâng cấp khi quán của bạn lớn lên." : "Chọn gói phù hợp, nâng cấp bất cứ lúc nào."}</p>
            </div>
            {plans.length ? (
              <div className="landing-grid landing-price-grid">
                {plans.map((plan) => {
                  const featured = plan.code === featuredCode;
                  const lines = planLines(plan);
                  return (
                    <article className={`landing-card landing-plan${featured ? " landing-plan-highlight" : ""}`} data-landing-reveal key={plan.code}>
                      <h3>{plan.name}</h3>
                      <p className="landing-price"><strong>{formatPlanAmount(plan.price_vnd)}</strong> {planPeriodLabel(plan.billing_months)}</p>
                      {plan.description && <p>{plan.description}</p>}
                      {plan.trial_days > 0 && <p className="landing-plan-trial">Dùng thử miễn phí {plan.trial_days} ngày</p>}
                      {lines.length > 0 && <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>}
                      {/* The sign-up form remembers the chosen plan (requested_plan) for the plan page. */}
                      <Link className={`landing-button${featured ? " landing-primary" : ""}`} href={`${signupHref}&plan=${encodeURIComponent(plan.code)}`}>
                        {plan.trial_days > 0 ? `Dùng thử ${plan.trial_days} ngày` : "Chọn gói"}
                      </Link>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="landing-plan-empty">Bảng giá đang được cập nhật. Bạn vẫn có thể tạo tài khoản và chọn gói sau.</p>
            )}
          </div>
        </section>

        <section id="cau-hoi" className="landing-container landing-section landing-faq">
          <div className="landing-heading">
            <h2 data-landing-reveal>Câu hỏi thường gặp</h2>
            <p>Những điều chủ quán hay hỏi trước khi bắt đầu.</p>
          </div>
          <div className="landing-faq-list">
            {faqs.map(({ question, answer }) => (
              <details className="landing-faq-item" key={question} data-landing-reveal>
                <summary>{question}<span aria-hidden="true" /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
          <p className="landing-faq-more">
            Vẫn còn thắc mắc?{" "}
            {current.contact_email ? <a href={`mailto:${current.contact_email}`}>Gửi email cho chúng tôi</a> : current.support_phone ? <a href={`tel:${current.support_phone}`}>Gọi cho chúng tôi</a> : <Link href={signupHref}>Tạo tài khoản và hỏi trong mục hỗ trợ</Link>}
          </p>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-top">
          <div className="landing-footer-brand">
            <Link className="landing-brand" href="/" aria-label={current.platform_name}>
              {current.logo_url
                ? <Image src={current.logo_url} width={160} height={64} alt={current.platform_name} unoptimized />
                : <><span aria-hidden="true" />{current.platform_name}</>}
            </Link>
            <p>{current.description || defaultPlatformSettings.description}</p>
            <Link className="landing-button landing-primary" href={signupHref}>Tạo gian hàng</Link>
          </div>
          <nav aria-label="Sản phẩm">
            <b>Sản phẩm</b>
            <a href="#tinh-nang">Tính năng</a>
            <a href="#cach-hoat-dong">Cách hoạt động</a>
            <a href="#bang-gia">Bảng giá</a>
            <a href="#cau-hoi">Câu hỏi thường gặp</a>
          </nav>
          <nav aria-label="Tài khoản">
            <b>Tài khoản</b>
            <Link href={signupHref}>Đăng ký</Link>
            <Link href="/login">Đăng nhập</Link>
            <Link href="/forgot-password">Quên mật khẩu</Link>
          </nav>
          <nav aria-label="Hỗ trợ">
            <b>Hỗ trợ</b>
            <Link href="/track-order">Tra cứu đơn hàng</Link>
            {current.contact_email && <a href={`mailto:${current.contact_email}`}>{current.contact_email}</a>}
            {current.support_phone && <a href={`tel:${current.support_phone}`}>{current.support_phone}</a>}
          </nav>
          <nav aria-label="Pháp lý">
            <b>Pháp lý</b>
            <Link href="/phap-ly/dieu-khoan-dich-vu">Điều khoản dịch vụ</Link>
            <Link href="/phap-ly/chinh-sach-bao-mat">Chính sách bảo mật</Link>
          </nav>
        </div>
        <div className="landing-container landing-footer-bottom">
          <small>© {new Date().getFullYear()} {current.platform_name}. Nền tảng bán hàng online cho quán ăn.</small>
          <a href="#platform-home">Lên đầu trang ↑</a>
        </div>
      </footer>
    </LandingTheme>
  );
}
