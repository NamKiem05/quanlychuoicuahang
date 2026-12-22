import { NextResponse, type NextRequest } from "next/server";
import { trustedClientIp } from "@/lib/security/client-ip";
import { createRateLimiter, hashSubject, type LimitCheck, type LimitDecision } from "@/lib/security/rate-limit";
import {
  classifyRequest, rateLimitPolicies, signedInWriteRule, type LimitRule, type RequestGroup,
} from "@/lib/security/rate-limit-config";

/** Upstash's own variable names, or the ones the Vercel Marketplace integration sets. Server-only (no NEXT_PUBLIC_). */
const redisUrl = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

const limiter = createRateLimiter({ url: redisUrl, token: redisToken });

/** Keys never hold a raw IP or user id; the token doubles as the secret (it never leaves the server). */
const hashSecret = redisToken ?? "";

type Subjects = { ip: string; user: string | null; store: string | null };

async function checksFor(rules: LimitRule[], subjects: Subjects): Promise<LimitCheck[]> {
  const checks: LimitCheck[] = [];
  for (const rule of rules) {
    const value = subjects[rule.by];
    if (!value) continue;
    checks.push({ id: rule.id, key: `rl:v1:${rule.id}:${await hashSubject(value, hashSecret)}`, limit: rule.limit, windowMs: rule.windowSeconds * 1000 });
  }
  return checks;
}

const statsKey = (group: RequestGroup | "write-user") => `rl:v1:blocked:${group}:${Math.floor(Date.now() / 60_000)}`;

/** 429 in the form the caller understands: JSON for APIs, server actions and RSC fetches, a short page otherwise. */
function tooManyRequests(request: NextRequest, decision: LimitDecision) {
  const headers = { "Retry-After": String(decision.retryAfterSeconds), "Cache-Control": "no-store" };
  const path = request.nextUrl.pathname;
  const wantsData = path.startsWith("/api/") || !["GET", "HEAD"].includes(request.method)
    || request.headers.has("rsc") || request.headers.has("next-action");
  if (wantsData) return NextResponse.json({ error: "rate_limited", retryAfter: decision.retryAfterSeconds }, { status: 429, headers });
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quá nhiều yêu cầu</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#f3f6fb;color:#203654;font-family:system-ui,sans-serif}.card{max-width:480px;padding:36px;border:1px solid #e2ebf5;border-radius:18px;background:white}h1{font-size:24px}p{line-height:1.7;color:#657b97}</style></head><body><main class="card"><h1>Quá nhiều yêu cầu</h1><p>Bạn đã mở trang quá nhanh. Vui lòng thử lại sau ${decision.retryAfterSeconds} giây.</p></main></body></html>`;
  return new NextResponse(html, { status: 429, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}

/** The store website a request is for, from the host the proxy already resolved; null on the platform itself. */
export type StoreHostHint = string | null;

/**
 * First check, before any session or database work, so a flood is turned away cheaply.
 * Returns a 429 response, or null to continue.
 */
export async function limitByRequest(request: NextRequest, storeHost: StoreHostHint) {
  if (!limiter.configured) return null;
  const group = classifyRequest(request.nextUrl.pathname, request.method);
  const policy = rateLimitPolicies[group];
  // Without a trusted IP (local development) every visitor shares one bucket; on Vercel this is always set.
  const subjects: Subjects = { ip: trustedClientIp(request.headers) ?? "unknown", user: null, store: storeHost };
  const decision = await limiter.check(await checksFor(policy.rules, subjects), { whenUnavailable: policy.whenUnavailable, statsKey: statsKey(group) });
  return decision.allowed ? null : tooManyRequests(request, decision);
}

/** Second check for signed-in writes, keyed on the user id from the verified JWT (never on anything the client sends). */
export async function limitSignedInWrite(request: NextRequest, userId: string) {
  if (!limiter.configured || ["GET", "HEAD"].includes(request.method)) return null;
  if (classifyRequest(request.nextUrl.pathname, request.method) !== "write") return null;
  const checks = await checksFor([signedInWriteRule], { ip: "", user: userId, store: null });
  const decision = await limiter.check(checks, { whenUnavailable: "local", statsKey: statsKey("write-user") });
  return decision.allowed ? null : tooManyRequests(request, decision);
}
