/**
 * Rate limits per request group. The proxy (src/lib/supabase/proxy.ts) classifies every request it sees
 * into one group and applies that group's rules through src/lib/security/rate-limit.ts.
 *
 * Limits are generous on purpose: Vietnamese mobile networks put many customers behind one IP (CGNAT), and
 * Next.js prefetches pages a visitor may open next. They stop floods like the one on 22/12/2026, not people.
 * Orders and sign-in themselves go from the browser straight to Supabase, so they are not counted here:
 * Supabase Auth limits sign-in, and the order functions are protected in the database.
 * No imports: unit tested in tests/rate-limit.test.mjs.
 */

export type RequestGroup = "page" | "api" | "auth" | "write" | "webhook";

/** What a counter is keyed on. Never a value the client sends: the trusted IP, the verified user, the host. */
export type LimitSubject = "ip" | "user" | "store";

export type LimitRule = { id: string; by: LimitSubject; limit: number; windowSeconds: number };

export type GroupPolicy = {
  rules: LimitRule[];
  /**
   * When Redis cannot be reached: "allow" lets requests through (pages must not go down with the limiter);
   * "local" keeps counting in this server instance's memory, a weaker but still useful guard.
   */
  whenUnavailable: "allow" | "local";
};

/** Every request to one store website together (its subdomain or custom domain). */
const perStore: LimitRule = { id: "store-all", by: "store", limit: 6000, windowSeconds: 60 };

export const rateLimitPolicies: Record<RequestGroup, GroupPolicy> = {
  // Page views, RSC fetches and prefetches.
  page: { rules: [{ id: "page-ip", by: "ip", limit: 600, windowSeconds: 60 }, perStore], whenUnavailable: "allow" },
  // Route handlers under /api (order lookup, GHN quote, order confirmation…); several have their own limits too.
  api: { rules: [{ id: "api-ip", by: "ip", limit: 120, windowSeconds: 60 }, perStore], whenUnavailable: "allow" },
  // Form posts on sign-in, password recovery and invitation pages (server actions around sign-in).
  auth: {
    rules: [
      { id: "auth-ip", by: "ip", limit: 20, windowSeconds: 60 },
      { id: "auth-ip-hour", by: "ip", limit: 200, windowSeconds: 3600 },
    ],
    whenUnavailable: "local",
  },
  // Other server actions and mutations (dashboard, admin, customer account).
  write: { rules: [{ id: "write-ip", by: "ip", limit: 120, windowSeconds: 60 }], whenUnavailable: "local" },
  // Payment and shipping providers: signed and deduplicated by the routes; only a ceiling against floods.
  webhook: { rules: [{ id: "webhook-ip", by: "ip", limit: 600, windowSeconds: 60 }], whenUnavailable: "allow" },
};

/** Checked once the session is known (after the JWT is verified): a signed-in account across all its devices. */
export const signedInWriteRule: LimitRule = { id: "write-user", by: "user", limit: 120, windowSeconds: 60 };

const authPages = ["/login", "/forgot-password", "/reset-password", "/auth", "/platform-invitation", "/staff-invitations"];
const underAny = (path: string, prefixes: string[]) => prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

export function classifyRequest(path: string, method: string): RequestGroup {
  const reading = method === "GET" || method === "HEAD";
  if (underAny(path, ["/api/webhooks"])) return "webhook";
  if (underAny(path, ["/api"])) return "api";
  if (!reading && underAny(path, authPages)) return "auth";
  if (!reading) return "write";
  return "page";
}
