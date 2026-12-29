/**
 * robots.txt and sitemap.xml text for the platform domain and for store websites.
 * Pure functions (no request or database access), so they are unit tested in tests/site-files.test.mjs.
 */

/** Platform pages that are private, per account, or flows with no content to index. */
const platformPrivatePaths = [
  "/admin", "/dashboard", "/select-store", "/merchant-plan", "/support-tickets", "/chap-thuan",
  "/api/", "/auth/", "/login", "/forgot-password", "/reset-password", "/platform-invitation", "/staff-invitations",
  "/customer", "/track-order", "/ban/", "/store-host/",
];

/** On a store website: its APIs, customer account, table QR links and order tracking. */
const storePrivatePaths = ["/api/", "/auth/", "/customer", "/ban/", "/track-order"];

function robots(disallow: string[], sitemap: string | null) {
  const lines = ["User-agent: *", "Allow: /", ...disallow.map((path) => `Disallow: ${path}`)];
  if (sitemap) lines.push("", `Sitemap: ${sitemap}`);
  return `${lines.join("\n")}\n`;
}

/** growdesk.vn: the landing page and legal pages are indexed; account and management pages are not. */
export function platformRobots(origin: string) {
  return robots(platformPrivatePaths, `${origin}/sitemap.xml`);
}

/** A store's own website (subdomain or verified custom domain). */
export function storeRobots(origin: string) {
  return robots(storePrivatePaths, `${origin}/sitemap.xml`);
}

/** Any host that is neither the platform nor a known store (preview deployments, localhost): not indexed. */
export function closedRobots() {
  return "User-agent: *\nDisallow: /\n";
}

export type SitemapEntry = { url: string; lastModified?: string | null };

const xmlEscapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const escapeXml = (value: string) => value.replace(/[&<>"']/g, (character) => xmlEscapes[character] ?? character);

/** A real timestamp as W3C datetime; anything unparsable is left out instead of guessed. */
function lastModified(value: string | null | undefined) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** <urlset> with each absolute https URL once (first entry wins). */
export function sitemapXml(entries: SitemapEntry[]) {
  const seen = new Set<string>();
  const rows: string[] = [];
  for (const entry of entries) {
    if (!entry.url.startsWith("https://") || seen.has(entry.url)) continue;
    seen.add(entry.url);
    const modified = lastModified(entry.lastModified);
    rows.push(`  <url><loc>${escapeXml(entry.url)}</loc>${modified ? `<lastmod>${modified}</lastmod>` : ""}</url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}${rows.length ? "\n" : ""}</urlset>\n`;
}

export type LegalSitemapDocument = { slug: string; effective_at: string };

/** Landing page, the feature and price pages, the legal index and each legal document in effect (dated by when that version took effect). */
export function platformSitemapEntries(origin: string, legal: LegalSitemapDocument[]): SitemapEntry[] {
  const valid = legal.filter((doc) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(doc.slug));
  const newest = valid.map((doc) => doc.effective_at).filter((value) => Number.isFinite(Date.parse(value))).sort().at(-1);
  return [
    { url: `${origin}/` },
    { url: `${origin}/tinh-nang` },
    { url: `${origin}/bang-gia` },
    { url: `${origin}/phap-ly`, lastModified: newest ?? null },
    ...valid.map((doc) => ({ url: `${origin}/phap-ly/${doc.slug}`, lastModified: doc.effective_at })),
  ];
}

export type SitemapThemePage = {
  id: string; kind: string; slug: string; visible: boolean; meta?: { noindex?: boolean } | null;
};

/** Page kinds that are templates or tools rather than content: product/category need a target, cart and search are per visitor. */
const unindexedKinds = new Set(["product", "category", "cart", "search"]);

/**
 * A store's home and its published theme pages that can be indexed: visible, not marked noindex, a content
 * page kind, and a slug the storefront actually serves at /pages/<slug>. The home page is "/", never /pages/<slug>.
 */
export function storeSitemapEntries(origin: string, pages: SitemapThemePage[], homeId: string | null): SitemapEntry[] {
  const home = pages.find((page) => page.id === homeId);
  const entries: SitemapEntry[] = home?.meta?.noindex ? [] : [{ url: `${origin}/` }];
  for (const page of pages) {
    if (page.id === homeId || !page.visible || page.meta?.noindex || unindexedKinds.has(page.kind)) continue;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.slug)) continue;
    entries.push({ url: `${origin}/pages/${page.slug}` });
  }
  return entries;
}
