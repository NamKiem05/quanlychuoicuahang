/**
 * Store slugs that collide with the app's own top-level routes (storefronts live at /<slug>).
 * The database enforces the same list (migrations 202612010003, 202612010008, 202612020004, 202612130010 and 202612290003, public.is_reserved_store_slug);
 * this copy gives the dashboard a clear message before the request reaches the database.
 */
export const reservedStoreSlugs = new Set([
  "admin", "api", "auth", "ban", "chap-thuan", "chat", "customer", "dashboard", "demo", "forgot-password", "login",
  "merchant-plan", "phap-ly", "platform-invitation", "reset-password", "select-store",
  "staff-invitations", "store-host", "support-tickets", "track-order", "www",
  // Public GrowDesk pages.
  "tinh-nang", "bang-gia",
  "cart-layout-check", "closed-notice-check", "editor-layout-check", "merchant-badge-check",
  "order-badge-check", "revenue-layout-check", "storefront-layout-check", "style-layout-check",
  "switch-layout-check",
  // Host names: stores also live at <slug>.<platform domain> (202612130010).
  "mail", "email", "smtp", "imap", "pop", "pop3", "mx", "ftp", "ns1", "ns2", "app", "cdn", "static",
  "assets", "img", "images", "media", "status", "help", "docs", "blog", "m", "growdesk",
  // Folders of public files.
  "pwa", "landing", "payments", "sounds", "support", "templates", "checkout-boundaries",
]);

export function isReservedStoreSlug(slug: string) {
  return reservedStoreSlugs.has(slug.toLowerCase());
}
