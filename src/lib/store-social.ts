/**
 * Store Zalo / Facebook links: what the owner types is turned into a canonical https URL, or
 * rejected. Same rules as the checks in migration 202611300011 (keep them in step).
 */
export type SocialResult = { ok: true; value: string | null } | { ok: false };

const ZALO = /^https:\/\/zalo\.me\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const FACEBOOK = /^https:\/\/(www\.|m\.)?(facebook\.com|fb\.com)\/[A-Za-z0-9._~/?=&%-]+$/;

/** Accepts a Vietnamese phone number (0xxx or +84xxx) or a zalo.me link. Empty → null. */
export function normalizeZalo(input: string): SocialResult {
  const text = input.trim();
  if (!text) return { ok: true, value: null };
  const digits = text.replace(/[\s.()-]/g, "");
  if (/^(\+?84|0)\d{8,10}$/.test(digits)) {
    return { ok: true, value: `https://zalo.me/${digits.replace(/^\+?84/, "0")}` };
  }
  const url = withScheme(text);
  if (!url || url.hostname.toLowerCase() !== "zalo.me") return { ok: false };
  const value = `https://zalo.me${url.pathname.replace(/\/+$/, "")}`;
  return value.length <= 200 && ZALO.test(value) ? { ok: true, value } : { ok: false };
}

/** Accepts a facebook.com / fb.com page link (with or without https://). Empty → null. */
export function normalizeFacebook(input: string): SocialResult {
  const text = input.trim();
  if (!text) return { ok: true, value: null };
  const url = withScheme(text);
  const host = url?.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
  if (!url || (host !== "facebook.com" && host !== "fb.com") || url.pathname === "/") return { ok: false };
  // profile.php?id=… pages need the query; other links drop tracking parameters.
  const query = url.pathname === "/profile.php" && url.searchParams.get("id") ? `?id=${url.searchParams.get("id")}` : "";
  const value = `https://www.facebook.com${url.pathname.replace(/\/+$/, "")}${query}`;
  return value.length <= 300 && FACEBOOK.test(value) ? { ok: true, value } : { ok: false };
}

function withScheme(text: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    return url.username || url.password || url.port ? null : url;
  } catch {
    return null;
  }
}
