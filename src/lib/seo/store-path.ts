import { reservedStoreSlugs } from "../reserved-store-slugs.ts";

/** Files answered at the root of the site. A new one (public/ or a route) must be added here or it is a 404. */
const rootFile = /^(robots\.txt|sitemap\.xml|google[a-z0-9]+\.html|BingSiteAuth\.xml)$/;

/**
 * The store an address asks for: "mino" for /mino, /mino/track-order and /mino/pages/x. null when the
 * address belongs to the app itself. Matches the routes under src/app/(storefront)/[storeSlug].
 */
export function storeSlugInPath(path: string) {
  const slug = /^\/([^/]+)(?:\/track-order|\/pages\/[^/]+)?\/?$/.exec(path)?.[1];
  if (!slug || slug.startsWith("_") || rootFile.test(slug) || reservedStoreSlugs.has(slug.toLowerCase())) return null;
  return slug;
}

/** The same rule as the database check on stores.slug. */
export function isStoreSlug(slug: string) {
  return slug.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}
