/*
 * Where GrowDesk runs, for the infrastructure page. On a serverless platform (Vercel) there is no fixed
 * application server whose CPU/RAM could be measured, so the page points to the platforms' own
 * dashboards instead of the Prometheus setup guide.
 */

/** Vercel sets VERCEL=1 for builds and functions it runs; null elsewhere (local, own server). */
export function serverlessHost(env: Record<string, string | undefined>): "vercel" | null {
  return env.VERCEL === "1" ? "vercel" : null;
}

/** Supabase dashboard pages for the project behind NEXT_PUBLIC_SUPABASE_URL (`<ref>.supabase.co`). */
export function supabaseDashboardLinks(supabaseUrl: string) {
  let ref: string | null = null;
  try {
    ref = new URL(supabaseUrl).hostname.match(/^([a-z0-9]{20})\.supabase\.co$/)?.[1] ?? null;
  } catch {
    ref = null;
  }
  const base = ref ? `https://supabase.com/dashboard/project/${ref}` : "https://supabase.com/dashboard";
  return { project: base, reports: ref ? `${base}/reports` : base, found: ref !== null };
}
