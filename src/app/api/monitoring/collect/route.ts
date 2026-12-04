import { createHash,timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { persistSample } from '@/lib/monitoring/collector';
import { probeSupabase } from '@/lib/monitoring/probes';
import { dispatchIncidentAlerts } from '@/lib/monitoring/alerts';

const digest=(v:string)=>createHash('sha256').update(v).digest();

export async function POST(request:Request) {
 const secret=process.env.MONITOR_COLLECTOR_TOKEN;
 if(!secret)return new Response(null,{status:503});
 if(!timingSafeEqual(digest(request.headers.get('authorization')??''),digest('Bearer '+secret)))return new Response(null,{status:403});
 const db=createAdminClient();
 const timeout=Math.min(10000,Math.max(500,Number(process.env.MONITOR_HEALTH_TIMEOUT_MS)||4000));
 const start=performance.now();
 const result=await db.from('stores').select('id').limit(1).abortSignal(AbortSignal.timeout(timeout));
 await Promise.all([persistSample({kind:'database',source:'Supabase Data API',status:result.error?503:200,duration_ms:Math.round(performance.now()-start)}),probeSupabase(timeout)]);
 const evaluated=await db.rpc('monitor_evaluate');
 // New incidents (from this run or from pg_cron's evaluation) are emailed to the platform admins.
 const alerts=await dispatchIncidentAlerts(db);
 return Response.json({evaluated:!evaluated.error,alerts},{status:evaluated.error?503:200,headers:{'Cache-Control':'no-store'}});
}
