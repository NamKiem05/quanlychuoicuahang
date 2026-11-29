import { monitorAccess } from '@/lib/monitoring/access';
import { monitorRoute, recordSample } from '@/lib/monitoring/collector';
import { probeSupabase } from '@/lib/monitoring/probes';
import { createClient } from "@/lib/supabase/server";
import { liveSessionStatus } from "@/lib/platform-account";

async function handle() {
  const headers = { "Cache-Control": "no-store, private" };
  try {
    const supabase = await createClient();
    const access = await monitorAccess({
      authenticated: async () => {const {data,error}=await supabase.auth.getClaims();return !error && Boolean(data?.claims?.sub);},
      session: () => liveSessionStatus(supabase),
      platformAdmin: async () => {const {data,error}=await supabase.rpc('monitor_can_read'); return error?null:data===true;}
    });
    if (access!==200) return Response.json({error:access===403?'forbidden':access===401?'unauthorized':'unavailable'}, {status:access,headers});
    const timeout = Math.min(10000, Math.max(500, Number(process.env.MONITOR_HEALTH_TIMEOUT_MS) || 4000));
    const services = probeSupabase(timeout);
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const { error } = await supabase.from("stores").select("id").limit(1).abortSignal(controller.signal);
      const elapsedMs = Math.round(performance.now() - started);
      recordSample({ kind: 'database', source: 'Supabase Data API', status: error ? 503 : 200, duration_ms: elapsedMs });
      return Response.json({ services: await services, checkedAt: new Date().toISOString(), database: { ok: !error, elapsedMs } }, { headers });
    } finally { clearTimeout(timer); }
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}

export const GET = monitorRoute('/api/admin/health', 'GET', handle);
