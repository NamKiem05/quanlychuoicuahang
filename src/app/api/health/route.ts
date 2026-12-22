import { readPlatformOperations } from "@/lib/platform-operations-state";

/** Above this, the last database check counts as slow (the site is up but pages will lag). */
const SLOW_MS = 2000;

/**
 * Health check for an outside uptime monitor (UptimeRobot, Better Stack…). Outside the proxy (src/proxy.ts),
 * so no session work, and the database answer comes from the shared 30-second check the proxy uses: however
 * often this is called, it costs at most one query per 30 seconds per server instance (5 s after a failure).
 * 200 while the database answers, 503 when the latest check failed, so the monitor can alert on status alone.
 * Reports only up/down and timings: no configuration, versions or errors.
 */
export async function GET() {
  const check = await readPlatformOperations();
  const database = !check.ok ? "unreachable" : check.latencyMs > SLOW_MS ? "slow" : "ok";
  return Response.json(
    {
      status: check.ok ? "ok" : "degraded",
      database,
      databaseLatencyMs: check.latencyMs,
      checkedAt: new Date(check.checkedAt).toISOString(),
      maintenance: check.value?.maintenance_enabled === true,
    },
    { status: check.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
