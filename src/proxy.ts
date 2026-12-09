import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // pwa/ and dashboard-sw.js are the store-management app's manifest, icons and service worker (no session needed).
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|pwa/|dashboard-sw\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
