/**
 * schema.org descriptions (JSON-LD) of GrowDesk for search engines and AI assistants.
 * Pure functions, unit tested in tests/structured-data.test.mjs. Only facts the pages also show:
 * no ratings, customer counts or claims that are not on the site.
 */

export const landingTitle = "Phần mềm quản lý quán ăn và website đặt món";
export const landingDescription =
  "GrowDesk giúp quán ăn, quán cà phê có website đặt món riêng, gọi món tại bàn bằng mã QR, màn hình bếp, quản lý thực đơn, đơn hàng và báo cáo doanh thu.";

type Organization = {
  name: string; origin: string; logo?: string | null; email?: string; phone?: string; profiles?: (string | null | undefined)[];
};
type PlanOffer = { name: string; price_vnd: number; billing_months: number };

const organizationId = (origin: string) => `${origin}/#organization`;
const absolute = (origin: string, url: string) => (/^https?:\/\//.test(url) ? url : `${origin}${url.startsWith("/") ? "" : "/"}${url}`);

export function organizationData({ name, origin, logo, email, phone, profiles = [] }: Organization) {
  const sameAs = profiles.filter((url): url is string => Boolean(url));
  return {
    "@type": "Organization",
    "@id": organizationId(origin),
    name,
    url: `${origin}/`,
    description: landingDescription,
    areaServed: "VN",
    ...(logo ? { logo: absolute(origin, logo) } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { telephone: phone } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function websiteData(name: string, origin: string) {
  return { "@type": "WebSite", name, url: `${origin}/`, inLanguage: "vi", publisher: { "@id": organizationId(origin) } };
}

/** The software itself, with each plan on sale as an offer. */
export function softwareData(name: string, origin: string, plans: PlanOffer[]) {
  return {
    "@type": "SoftwareApplication",
    name,
    url: `${origin}/`,
    description: landingDescription,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    inLanguage: "vi",
    provider: { "@id": organizationId(origin) },
    ...(plans.length ? {
      offers: plans.map((plan) => ({
        "@type": "Offer",
        name: plan.name,
        price: plan.price_vnd,
        priceCurrency: "VND",
        url: `${origin}/bang-gia`,
        priceSpecification: {
          "@type": "UnitPriceSpecification", price: plan.price_vnd, priceCurrency: "VND",
          billingDuration: plan.billing_months, unitCode: "MON",
        },
      })),
    } : {}),
  };
}

export function faqData(faqs: { question: string; answer: string }[]) {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map(({ question, answer }) => ({
      "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
}

export function breadcrumbData(origin: string, name: string, path: string) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Trang chủ", item: `${origin}/` },
      { "@type": "ListItem", position: 2, name, item: `${origin}${path}` },
    ],
  };
}

/** Text for a <script type="application/ld+json">: "<" is escaped so admin-written text cannot close the tag. */
export function jsonLdText(graph: object[]) {
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}
