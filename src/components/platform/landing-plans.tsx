import Link from "next/link";
import { formatPlanAmount, monthlyPrice, planLines, planPeriodLabel, type ServicePlan } from "@/lib/merchant-plans";
import { signupHref } from "./landing-content";
import { Icon } from "./landing-preview";

/** Shown only when the catalogue cannot be read, labelled as reference prices. */
const referencePlans = [
  { name: "Cơ bản", amount: 99_000, lines: ["Quản lý đơn hàng", "Quản lý sản phẩm và thực đơn", "Theo dõi hoạt động cơ bản"], featured: false },
  { name: "Nâng cao", amount: 199_000, lines: ["Tất cả tính năng gói Cơ bản", "Đầy đủ chức năng quản lý", "Công cụ hỗ trợ vận hành nâng cao"], featured: true },
  { name: "Marketplace", amount: 299_000, lines: ["Tất cả tính năng gói Nâng cao", "Đăng ký tham gia Marketplace GrowDesk theo chính sách nền tảng"], featured: false },
];

/** Plan cards from the plans on sale, or the reference ones when the catalogue failed to load. */
export function planCards(plans: ServicePlan[], failed: boolean) {
  const featuredCode = plans.find((plan) => plan.code === "plus")?.code ?? (plans.length > 1
    ? [...plans].sort((a, b) => b.features.length - a.features.length || monthlyPrice(b) - monthlyPrice(a))[0].code
    : undefined);
  const marketplace = plans.find((plan) => plan.code === "marketplace");
  return plans.length ? plans.map((plan) => ({
    name: plan.name,
    amount: plan.price_vnd,
    period: plan.billing_months,
    lines: planLines(plan),
    description: plan.description,
    trial: plan.trial_days,
    featured: plan.code === featuredCode,
    href: `${signupHref}&plan=${encodeURIComponent(plan.code)}`,
    marketplace: plan === marketplace,
  })) : failed ? referencePlans.map((plan) => ({
    ...plan, period: 1, description: null, trial: 0, href: signupHref, marketplace: plan.name === "Marketplace",
  })) : [];
}

export default function LandingPlans({ cards: pricing }: { cards: ReturnType<typeof planCards> }) {
  return (
<div className="gd-pricing-stage">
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
    </div>
  );
}
