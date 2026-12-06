import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.GROWDESK_TEST_DIST_DIR ? { distDir: process.env.GROWDESK_TEST_DIST_DIR } : {}),
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  logging: { incomingRequests: { ignore: [/\/auth\/callback(?:\?|$)/] } },
  // Vercel refuses request bodies over 4.5 MB; uploads through server actions stay under it (menu photos 4 MB, ticket files 4 MB).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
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
