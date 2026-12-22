import { isIP } from "node:net";

/**
 * The visitor's IP, only from a source the client cannot forge: on Vercel, `x-vercel-forwarded-for`, which
 * Vercel's edge sets itself (the same header the GHN quote limit uses). `x-forwarded-for` and `x-real-ip`
 * are never read: anyone can send them. Elsewhere (local development) there is no trusted source: null.
 */
export function trustedClientIp(headers: Pick<Headers, "get">, env: Record<string, string | undefined> = process.env) {
  if (env.VERCEL !== "1") return null;
  const ip = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return isIP(ip) ? ip : null;
}
