/** Host shown before a store link (e.g. "growdesk.vn/"); empty when the app URL is not configured. */
export function storeUrlPrefix() {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
    return url.protocol === "http:" || url.protocol === "https:" ? `${url.host}/` : "";
  } catch {
    return "";
  }
}

/** The platform domain stores get a subdomain of (NEXT_PUBLIC_PLATFORM_DOMAIN, e.g. "growdesk.vn"), or "" when off. */
export function platformDomain() {
  return (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^\.+|[./]+$/g, "");
}

/**
 * The link customers get for a store: https://<slug>.<platform domain> once subdomains are on,
 * otherwise the path /<slug> on the current site (which keeps working either way).
 */
export function storeHref(slug: string) {
  const domain = platformDomain();
  return domain ? `https://${slug}.${domain}` : `/${slug}`;
}

/** The store's address as shown to the owner, without the protocol ("mino.growdesk.vn" or "growdesk.vn/mino"). */
export function storeDisplayUrl(slug: string) {
  const domain = platformDomain();
  return domain ? `${slug}.${domain}` : `${storeUrlPrefix() || "/"}${slug}`;
}

/** A platform page (login, legal…) linked from a storefront: absolute on the platform domain once stores have subdomains. */
export function platformHref(path: string) {
  const domain = platformDomain();
  return domain ? `https://${domain}${path}` : path;
}
