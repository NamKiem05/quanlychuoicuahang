/**
 * Store slugs that collide with the app's own top-level routes (storefronts live at /<slug>).
 * The database enforces the same list (migrations 202612010003, 202612010008 and 202612020004, public.is_reserved_store_slug);
 * this copy gives the dashboard a clear message before the request reaches the database.
 */
export const reservedStoreSlugs = new Set([
  "admin", "api", "auth", "ban", "chap-thuan", "chat", "customer", "dashboard", "demo", "forgot-password", "login",
  "merchant-plan", "phap-ly", "platform-invitation", "reset-password", "select-store",
  "staff-invitations", "store-host", "support-tickets", "track-order", "www",
  "cart-layout-check", "closed-notice-check", "editor-layout-check", "merchant-badge-check",
  "order-badge-check", "revenue-layout-check", "storefront-layout-check", "style-layout-check",
  "switch-layout-check",
]);

export function isReservedStoreSlug(slug: string) {
  return reservedStoreSlugs.has(slug.toLowerCase());
}
