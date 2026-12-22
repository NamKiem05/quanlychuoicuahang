import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // pwa/ and dashboard-sw.js are the store-management app's manifest, icons and service worker (no session needed).
  // api/csp-report only logs browser policy reports: no session or maintenance lookup per report.
  // api/health is for an outside uptime monitor: no session work, and it reports maintenance instead of being blocked by it.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/csp-report|api/health$|pwa/|dashboard-sw\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
