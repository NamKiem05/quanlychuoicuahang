import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { includedEverywhere } from "@/components/platform/feature-catalogue";
import { signupHref, signupLabelFor } from "@/components/platform/landing-content";
import LandingPageFrame from "@/components/platform/landing-page-frame";
import LandingPlans, { planCards } from "@/components/platform/landing-plans";
import { Icon } from "@/components/platform/landing-icons";
import { getAppOrigin } from "@/lib/app-origin";
import { formatPlanAmount, loadServicePlans, planFeatures, planPeriodLabel, type ServicePlan } from "@/lib/merchant-plans";
import { featureEnabled } from "@/lib/mvp-features";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { platformPageMetadata } from "@/lib/seo/platform-page";
import { breadcrumbData, faqData, organizationData, softwareData } from "@/lib/seo/structured-data";
import { createClient } from "@/lib/supabase/server";

const path = "/bang-gia";

/** The answers follow the rules of /merchant-plan (upgrade, expiry, payment by transfer). */
const questions = [
  { question: "Thanh toán gói dịch vụ bằng cách nào?", answer: "Bạn quét mã QR để chuyển khoản, số tiền và nội dung đã điền sẵn. Gói tự kích hoạt khi hệ thống nhận được tiền." },
  { question: "Đang dùng gói thấp có nâng cấp giữa kỳ được không?", answer: "Được. Gói mới có hiệu lực ngay và bạn chỉ trả phần chênh lệch cho số ngày còn lại. Chuyển sang gói thấp hơn sẽ áp dụng từ kỳ tiếp theo." },
  { question: "Hết hạn gói thì dữ liệu của quán có mất không?", answer: "Không. Quán tạm ngưng nhận đơn mới và các tính năng của gói bị khóa, còn thực đơn, đơn hàng và khách hàng vẫn được giữ. Gia hạn là hoạt động lại ngay." },
  { question: "GrowDesk có giữ tiền bán hàng của quán không?", answer: "Không. Khách trả tiền mặt hoặc chuyển khoản thẳng vào tài khoản ngân hàng của quán." },
];

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return platformPageMetadata(path, "Bảng giá phần mềm quản lý quán ăn",
    "Giá các gói dịch vụ GrowDesk cho quán ăn, quán cà phê và những tính năng có trong từng gói.");
}

const limit = (value: number | null, unit: string) => value === null ? "Không giới hạn" : `Tối đa ${value.toLocaleString("vi-VN")} ${unit}`;
const limitRows: { label: string; value: (plan: ServicePlan) => string }[] = [
  { label: "Nhân viên", value: (plan) => plan.staff_limit === 0 ? "Chỉ chủ quán" : limit(plan.staff_limit, "người") },
  { label: "Số món", value: (plan) => limit(plan.product_limit, "món") },
  { label: "Đơn mỗi tháng", value: (plan) => limit(plan.monthly_order_limit, "đơn") },
];

export default async function PricingPage() {
  await connection();
  const supabase = await createClient();
  const [{ settings }, origin, { plans, error }] = await Promise.all([
    getPlatformSettings(), getAppOrigin(), loadServicePlans(supabase, { onSale: true }),
  ]);
  const current = settings ?? defaultPlatformSettings;
  const signupLabel = signupLabelFor(plans);
  const cards = planCards(plans, Boolean(error));
  const paidRows = planFeatures.filter(({ id }) => (id !== "custom_domains" || featureEnabled("customDomains")) && plans.some((plan) => plan.features.includes(id)));
  const mark = (included: boolean) => included
    ? <span className="gd-compare-yes"><Icon name="check" size={18} /><span>Có</span></span>
    : <span className="gd-compare-no">Không có</span>;

  return (
    <LandingPageFrame page={path} settings={current} signupLabel={signupLabel} closing="Chọn gói xong là tạo được cửa hàng."
      structuredData={origin ? [
        organizationData({ name: current.platform_name, origin, logo: current.logo_url, email: current.contact_email, phone: current.support_phone }),
        softwareData(current.platform_name, origin, plans),
        faqData(questions),
        breadcrumbData(origin, "Bảng giá", path),
      ] : []}>
      <section className="gd-pricing-section gd-page-pricing">
        <div className="landing-container">
          <div className="gd-heading gd-pricing-heading">
            <h1>Bảng giá <span className="ld-accent">GrowDesk</span></h1>
            <p>{error ? "Mức giá tham khảo. Xem giá và quyền lợi hiện hành ở bước chọn gói." : "Trả theo kỳ, đổi gói khi quán cần."}</p>
          </div>
          {cards.length ? <LandingPlans cards={cards} />
            : <p className="gd-empty">Bảng giá đang được cập nhật. Bạn có thể <Link href={signupHref}>tạo tài khoản</Link> và chọn gói sau.</p>}
        </div>
      </section>
      {plans.length > 0 && <section className="landing-container gd-compare" aria-labelledby="gd-compare-title">
        <h2 id="gd-compare-title">So sánh các gói</h2>
        <div className="gd-compare-scroll" role="region" aria-labelledby="gd-compare-title" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Tính năng</th>{plans.map((plan) => <th scope="col" key={plan.code}>
              {plan.name}<small>{formatPlanAmount(plan.price_vnd)} {planPeriodLabel(plan.billing_months)}</small></th>)}</tr></thead>
            <tbody>
              {limitRows.map(({ label, value }) => <tr key={label}><th scope="row">{label}</th>{plans.map((plan) => <td key={plan.code}>{value(plan)}</td>)}</tr>)}
              {includedEverywhere.map((label) => <tr key={label}><th scope="row">{label}</th>{plans.map((plan) => <td key={plan.code}>{mark(true)}</td>)}</tr>)}
              {paidRows.map(({ id, label }) => <tr key={id}><th scope="row">{label}</th>{plans.map((plan) => <td key={plan.code}>{mark(plan.features.includes(id))}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
        <p className="gd-section-more"><Link href="/tinh-nang">Xem từng tính năng làm được gì<Icon name="arrow" size={17} /></Link></p>
      </section>}
      <section className="landing-container gd-page-questions" aria-labelledby="gd-page-questions-title">
        <h2 id="gd-page-questions-title">Hỏi về gói dịch vụ</h2>
        <dl>{questions.map(({ question, answer }) => <div key={question}><dt>{question}</dt><dd>{answer}</dd></div>)}</dl>
      </section>
    </LandingPageFrame>
  );
}
