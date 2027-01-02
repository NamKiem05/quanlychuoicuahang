import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  ...(process.env.GROWDESK_TEST_DIST_DIR ? { distDir: process.env.GROWDESK_TEST_DIST_DIR } : {}),
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The PDF of a legal document: the library reads its fonts from disk, so they must ship with that route.
  serverExternalPackages: ["pdfmake"],
  outputFileTracingIncludes: { "/admin/legal/*/phien-ban/*/pdf": ["./node_modules/pdfmake/fonts/Roboto/*.ttf"] },
  logging: { incomingRequests: { ignore: [/\/auth\/callback(?:\?|$)/] } },
  // Vercel refuses request bodies over 4.5 MB; uploads through server actions stay under it (menu photos 4 MB, ticket files 4 MB).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  // Security headers on every response (CSP Report-Only until CSP_MODE=enforce): src/lib/security-headers.ts.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
