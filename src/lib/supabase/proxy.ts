import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions, getSupabaseEnv, hasSupabaseEnv, sessionCookieSettings } from "./env";
import { recoveryHeaders } from "@/lib/auth/recovery-headers";
import { sessionUnavailableResponse } from "@/lib/auth/session-unavailable";
import { twoFactorPath } from "@/lib/auth/two-factor";
import { logLoadFailure } from "@/lib/load-failure";
import { anonymousClient, readPlatformOperations } from "@/lib/platform-operations-state";
import { storeSlugCache } from "@/lib/storefront-cache";
import { isStoreSlug, storeSlugInPath } from "@/lib/seo/store-path";
import { limitByRequest, limitSignedInWrite } from "@/lib/security/request-guard";

export function getRequestHostname(request: NextRequest) {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const rawHost = forwardedHost || request.headers.get("host") || request.nextUrl.host;
  try {
    return new URL(`http://${rawHost}`).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

export function getPlatformDomain() {
  return process.env.NEXT_PUBLIC_PLATFORM_DOMAIN?.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^\.+|[./]+$/g, "") ?? "";
}

/** "mino" for mino.growdesk.vn (one label, not www); null on the platform domain itself or any other host. */
export function storeSubdomainSlug(hostname: string) {
  const platformDomain = getPlatformDomain();
  if (!platformDomain || !hostname.endsWith(`.${platformDomain}`)) return null;
  const slug = hostname.slice(0, -(platformDomain.length + 1));
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug) && slug !== "www" ? slug : null;
}

/**
 * On a store subdomain only the storefront lives: its home, its order page, theme pages, table QR pages,
 * the APIs they call and static files. An old /<slug> link drops the slug; every other page (login,
 * dashboard, legal pages…) moves to the platform domain, where the session cookies are.
 */
function storeSubdomainRedirect(request: NextRequest) {
  const slug = storeSubdomainSlug(getRequestHostname(request));
  if (!slug) return null;
  const path = request.nextUrl.pathname;
  const storefrontPath = path === "/" || path === "/track-order" || /^\/(pages|ban|api|auth|customer)(\/|$)/.test(path) || /\.[a-z0-9]+$/i.test(path);
  if (storefrontPath) return null;
  const destination = request.nextUrl.clone();
  if (path === `/${slug}` || path.startsWith(`/${slug}/`)) {
    // Same store host the visitor typed (behind a proxy nextUrl may carry an internal host).
    const typedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host");
    if (typedHost) destination.host = typedHost;
    destination.pathname = path.slice(slug.length + 1) || "/";
  } else {
    destination.protocol = "https:";
    destination.host = getPlatformDomain();
    destination.port = "";
  }
  return NextResponse.redirect(destination, { status: 307, headers: { "Cache-Control": "no-store" } });
}

async function loadActiveSlug(slug: string) {
  const { data, error } = await anonymousClient()
    .from("stores")
    .select("slug")
    .eq("slug", slug)
    .eq("status", "active")
    .abortSignal(AbortSignal.timeout(2500))
    .maybeSingle();
  if (error) throw error;
  return data ? slug : null;
}

/**
 * An address no active store answers to (/khong-co-trang-nay). Store pages start streaming before they know
 * that, so without this check they answer 200 and search engines keep the address.
 */
async function isMissingStorePath(request: NextRequest) {
  if (!["GET", "HEAD"].includes(request.method)) return false;
  const slug = storeSlugInPath(request.nextUrl.pathname);
  if (!slug) return false;
  if (!isStoreSlug(slug)) return true;
  // Without an answer from the database the page decides, and offers to try again.
  return (await storeSlugCache().read(slug, () => loadActiveSlug(slug)).catch(() => slug)) === null;
}

export async function resolveStoreSlug(request: NextRequest, supabase: Awaited<ReturnType<typeof createServerClient>>) {
  const hostname = getRequestHostname(request);
  if (!hostname || hostname === "localhost" || hostname.includes(":")) return null;

  const platformDomain = getPlatformDomain();
  // The platform itself (growdesk.vn) is never a store: skip the custom-domain lookup.
  if (platformDomain && hostname === platformDomain) return null;
  if (platformDomain && hostname.endsWith(`.${platformDomain}`)) {
    const slug = storeSubdomainSlug(hostname);
    if (!slug) return null;
    // Without an answer from the database, go on to the store page: it checks the store itself and offers to try again.
    return storeSlugCache().read(slug, () => loadActiveSlug(slug)).catch(() => slug);
  }

  const { data, error } = await supabase.rpc("resolve_custom_store_hostname", {
    requested_hostname: hostname,
  });
  return error || typeof data !== "string" ? null : data;
}

export async function updateSession(request: NextRequest) {
  const subdomainRedirect = storeSubdomainRedirect(request);
  if (subdomainRedirect) return subdomainRedirect;
  const path = request.nextUrl.pathname;
  // Rate limit first, before any session or database work (src/lib/security/rate-limit-config.ts).
  // A store website is counted by its host; the platform domain and local hosts are not a store.
  const hostname = getRequestHostname(request);
  const platform = getPlatformDomain();
  const storeHost = hostname && platform && hostname !== platform && hostname !== `www.${platform}` && hostname !== "localhost" && !hostname.includes(":") ? hostname : null;
  const limited = await limitByRequest(request, storeHost);
  if (limited) return limited;
  const recoveryCallback = path === "/auth/callback" && request.nextUrl.searchParams.get("next") === "reset-password";
  if (path === "/forgot-password" || path === "/reset-password" || recoveryCallback) {
    return NextResponse.next({ headers: recoveryHeaders });
  }
  if (!hasSupabaseEnv()) {
    return NextResponse.next({ request });
  }

  const { url, publishableKey } = getSupabaseEnv();
  const { preferenceCookie, optionsFor } = sessionCookieSettings(url);
  const sessionOnly = request.cookies.get(preferenceCookie)?.value === "1";
  let response = NextResponse.next({ request });
  function carrySessionCookies(target: NextResponse) {
    const changed = response.cookies.getAll();
    changed.forEach((cookie) => target.cookies.set(cookie));
    if (changed.length) target.headers.set("Cache-Control", "private, no-store");
    return target;
  }

  const supabase = createServerClient(url, publishableKey, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );

        response = carrySessionCookies(NextResponse.next({ request }));
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, optionsFor(name, options, sessionOnly)),
        );
        Object.entries(headers).forEach(([name, value]) =>
          response.headers.set(name, value),
        );
      },
    },
  });

  const { data: auth } = await supabase.auth.getClaims();
  if (auth?.claims?.sub) {
    const userLimited = await limitSignedInWrite(request, String(auth.claims.sub));
    if (userLimited) return carrySessionCookies(userLimited);
  }
  const exempt = ["/admin", "/login", "/auth", "/api/webhooks", "/_next"].some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  if (!exempt) {
    // Shared by every request for 30 seconds (src/lib/platform-operations-state.ts): one query, not one per request.
    // Unknown (never read successfully) keeps the site open, as before.
    const operations = (await readPlatformOperations()).value;
    if (operations?.maintenance_enabled === true) {
      const headers = { "Cache-Control": "no-store", "Retry-After": "300" };
      if (path.startsWith("/api/") || !["GET", "HEAD"].includes(request.method)) return carrySessionCookies(NextResponse.json({ error: "maintenance", message: operations.maintenance_message }, { status: 503, headers }));
      const message = String(operations.maintenance_message).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
      const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hệ thống đang bảo trì</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#f3f6fb;color:#203654;font-family:system-ui,sans-serif}.card{max-width:520px;padding:40px;border:1px solid #e2ebf5;border-radius:18px;background:white;box-shadow:0 12px 40px #263f6015}h1{font-size:26px}p{line-height:1.7;color:#657b97;white-space:pre-wrap}</style></head><body><main class="card"><h1>Hệ thống đang bảo trì</h1><p>${message}</p></main></body></html>`;
      return carrySessionCookies(new NextResponse(html, { status: 503, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } }));
    }
  }

  const protectedPath = ["/admin", "/dashboard", "/select-store", "/merchant-plan", "/chap-thuan", "/api/admin", "/customer", "/staff-invitations"]
    .some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  const authFlow = path === "/login" || path === "/auth" || path.startsWith("/auth/");
  if (auth?.claims?.sub && !authFlow) {
    const { data: session, error, status } = await supabase.rpc("growdesk_session_status", { record_activity: false });
    if (error?.code === "PT401" || session?.status === "expired") {
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      const headers = { "Cache-Control": "no-store" };
      const expired = request.method !== "GET" || path.startsWith("/api/")
        ? NextResponse.json({ error: "session_expired" }, { status: 401, headers })
        : NextResponse.redirect(new URL("/login?message=session-expired", request.url), { headers });
      return carrySessionCookies(expired);
    }
    if (protectedPath && session?.status === "mfa_required") {
      // Password only so far: the authenticator code comes before any store or admin page.
      const headers = { "Cache-Control": "no-store" };
      const pending = request.method !== "GET" || path.startsWith("/api/")
        ? NextResponse.json({ error: "mfa_required" }, { status: 401, headers })
        : NextResponse.redirect(new URL(twoFactorPath(path + request.nextUrl.search), request.url), { headers });
      return carrySessionCookies(pending);
    }
    if (protectedPath && (error || session?.status !== "active")) {
      logLoadFailure("session_proxy", error, status);
      const { body, init } = sessionUnavailableResponse(request);
      return carrySessionCookies(new NextResponse(body, init));
    }
  }
  if (path === "/login" || protectedPath || auth?.claims?.sub) response.headers.set("Cache-Control", "private, no-store");
  // On a store's own domain, /track-order is that store's tracking page; elsewhere it stays the platform one.
  if (path === "/" || path === "/track-order" || /^\/pages\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) {
    const storeSlug = await resolveStoreSlug(request, supabase);
    if (storeSlug) {
      const destination = request.nextUrl.clone();
      destination.pathname = `/store-host/${storeSlug}${path === "/" ? "" : path}`;
      const rewriteResponse = NextResponse.rewrite(destination, { request });
      if (auth?.claims?.sub) rewriteResponse.headers.set("Cache-Control", "private, no-store");
      return carrySessionCookies(rewriteResponse);
    }
    // A subdomain with no active store behind it (typo, store closed): send the visitor to the platform.
    if (storeSubdomainSlug(getRequestHostname(request))) {
      const home = request.nextUrl.clone();
      home.protocol = "https:"; home.host = getPlatformDomain(); home.port = ""; home.pathname = "/"; home.search = "";
      return carrySessionCookies(NextResponse.redirect(home, { status: 307, headers: { "Cache-Control": "no-store" } }));
    }
  }
  // An address no route matches gets app/not-found.tsx with status 404 (a status set on a rewrite is ignored).
  if (await isMissingStorePath(request)) {
    const missing = request.nextUrl.clone();
    missing.pathname = "/_khong-tim-thay/trang/nay";
    return carrySessionCookies(NextResponse.rewrite(missing, { request, headers: { "Cache-Control": "private, no-store" } }));
  }
  return response;
}
