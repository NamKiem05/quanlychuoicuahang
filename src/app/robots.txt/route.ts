import type { NextRequest } from "next/server";
import { closedRobots, platformRobots, storeRobots } from "@/lib/seo/site-files";
import { resolveSiteHost } from "@/lib/seo/site-host";

/**
 * robots.txt for whichever site the request is for. A route (not app/robots.ts) because the answer depends
 * on the host: the platform, each store's subdomain or custom domain, or anything else.
 * Without this route, /robots.txt fell through to (storefront)/[storeSlug] as the store slug "robots.txt".
 */
export async function GET(request: NextRequest) {
  const site = await resolveSiteHost(request);
  if (site.kind === "missing-store") {
    return new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const body = site.kind === "platform" ? platformRobots(site.origin) : site.kind === "store" ? storeRobots(site.origin) : closedRobots();
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // Shared caches key on the host, so one store's file is never served for another.
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
      Vary: "Host",
    },
  });
}
