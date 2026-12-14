import { notFound } from "next/navigation";

/**
 * MVP scope: the platform serves food & drink stores only.
 *
 * Retail and advanced features stay in the codebase but are hidden and their
 * pages return 404. Set NEXT_PUBLIC_FOOD_ONLY_MVP=false to turn every feature
 * back on. NEXT_PUBLIC_ so client components (sidebars, storefront) read the
 * same value as the server; it is inlined at build time, so rebuild after a change.
 */
export const foodOnlyMvp = process.env.NEXT_PUBLIC_FOOD_ONLY_MVP !== "false";

export type MvpFeature =
  /** Retail-only tools: brands, inventory, product variants, retail stores. */
  | "retail"
  /** GHN parcel shipping. Food stores deliver themselves for a flat fee. */
  | "ghn"
  | "customDomains"
  /** Merchant Theme Studio. Stores keep the default theme and the basic appearance page. */
  | "themeStudio"
  | "promotions"
  | "reviews"
  /** Admin service invoices (issue an invoice, then record the transfer). Plans are paid by VNPay or approved transfers. */
  | "serviceInvoices"
  /** Menu entries for features that are not built yet ("Sắp có"). */
  | "comingSoon";

// "promotions" (coupon codes) stays on: food stores run discounts too.
// "reviews" turned back on 2026-12-09: one review per completed order, published at once; dish stars come from it.
const disabledInMvp: ReadonlySet<MvpFeature> = new Set<MvpFeature>([
  "retail", "ghn", "customDomains", "themeStudio", "serviceInvoices", "comingSoon",
]);

export function featureEnabled(feature: MvpFeature) {
  return !foodOnlyMvp || !disabledInMvp.has(feature);
}

/** Server pages and actions: answer 404 for a feature outside the MVP scope. */
export function requireFeature(feature: MvpFeature) {
  if (!featureEnabled(feature)) notFound();
}
