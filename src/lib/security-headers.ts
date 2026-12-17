/**
 * HTTP security headers for every response (applied in next.config.ts → headers()).
 *
 * Content-Security-Policy starts as Report-Only: browsers report what the policy would block to
 * /api/csp-report without blocking anything. Set CSP_MODE=enforce (at build time) once the reports show
 * no legitimate source is missing.
 *
 * Why 'unsafe-inline' for scripts: Next.js streams its page data as inline <script> tags, and the root
 * layout has an inline theme script. Without it the alternative is a per-request nonce, which forces
 * every page to render dynamically and turns off the cached shells (cacheComponents). Do not add script
 * hashes next to it: a hash makes browsers ignore 'unsafe-inline' and would block Next's own scripts.
 */

type Env = Record<string, string | undefined>;

export const cspReportPath = "/api/csp-report";

/** VNPAY's sandbox payment page: the default when VNPAY_PAYMENT_URL is not set (see lib/payments/vnpay.ts). */
const vnpaySandboxOrigin = "https://sandbox.vnpayment.vn";

function originOf(value: string | undefined, allowHttp: boolean) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol === "https:" || (allowHttp && url.protocol === "http:")) return url.origin;
  } catch {
    /* Ignore malformed configuration: the source is simply not allowed. */
  }
  return null;
}

function unique(values: (string | null)[]) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

export type CspOptions = { dev: boolean; enforce: boolean };

export function contentSecurityPolicy(env: Env, { dev, enforce }: CspOptions) {
  const supabase = originOf(env.NEXT_PUBLIC_SUPABASE_URL, dev);
  const app = originOf(env.NEXT_PUBLIC_APP_URL, dev);
  const payment = originOf(env.VNPAY_PAYMENT_URL, false) ?? vnpaySandboxOrigin;

  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    // Next.js page data and the theme script are inline (see the note above); eval only for dev tooling.
    ["script-src", ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])]],
    // React style attributes, the maintenance page and Google Fonts stylesheets (admin, legal pages).
    ["style-src", ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]],
    // Store photos (Supabase Storage), banner and favicon links admins enter, map tiles, QR codes (data:),
    // and local previews before upload (blob:).
    ["img-src", ["'self'", "data:", "blob:", "https:"]],
    ["font-src", ["'self'", "data:", "https://fonts.gstatic.com"]],
    // Supabase REST/Auth/Storage and Realtime (WebSocket); dev adds the hot-reload socket.
    ["connect-src", unique(["'self'", app, supabase, supabase?.replace(/^http/, "ws") ?? null, ...(dev ? ["ws://localhost:*", "ws://127.0.0.1:*"] : [])])],
    ["media-src", ["'self'", "blob:"]],
    ["worker-src", ["'self'", "blob:"]],
    ["manifest-src", ["'self'"]],
    ["frame-src", ["'none'"]],
    ["frame-ancestors", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    // Forms post to the app itself; a form-submitted server action may redirect to the payment page.
    ["form-action", unique(["'self'", app, payment])],
  ];
  const policy = directives.map(([name, sources]) => `${name} ${sources.join(" ")}`);
  // Ignored (with a console warning) in Report-Only, so it is only sent when enforcing; never on http dev.
  if (enforce && !dev) policy.push("upgrade-insecure-requests");
  policy.push(`report-uri ${cspReportPath}`, "report-to csp");
  return policy.join("; ");
}

/** Browser features the app does not use are off; geolocation and fullscreen stay for GrowDesk pages. */
export const permissionsPolicy = [
  "camera=()",
  "microphone=()",
  "geolocation=(self)",
  "fullscreen=(self)",
  "payment=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "bluetooth=()",
  "midi=()",
  "display-capture=()",
  "browsing-topics=()",
].join(", ");

export function securityHeaders(env: Env = process.env) {
  const dev = env.NODE_ENV !== "production";
  const enforce = env.CSP_MODE?.trim().toLowerCase() === "enforce";
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    // No GrowDesk page is meant to be framed; CSP frame-ancestors says the same for modern browsers.
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: permissionsPolicy },
    // OAuth and payment pages open by full-page redirects, not popups that need window.opener.
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Reporting-Endpoints", value: `csp="${cspReportPath}"` },
    {
      key: enforce ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
      value: contentSecurityPolicy(env, { dev, enforce }),
    },
  ];
}
