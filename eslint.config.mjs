import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".next-test/**",
    ".next-build-check/**",
    // Supabase Edge Functions run on Deno (npm: imports, Deno globals), outside the Next.js build.
    "supabase/functions/**",
    // Temporary build output folders (.next-pb, .next-s, ...), also excluded by .gitignore.
    ".next-*/**",
  ]),
]);

export default eslintConfig;
