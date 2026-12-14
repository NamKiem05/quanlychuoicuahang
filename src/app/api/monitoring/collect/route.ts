import { createHash,timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { exportSample } from '@/lib/monitoring/adapters';
import { persistSample, type Sample } from '@/lib/monitoring/collector';
import { probeDataApi, probeSupabase } from '@/lib/monitoring/probes';
import { dispatchIncidentAlerts } from '@/lib/monitoring/alerts';
import { dispatchSecurityAlerts } from '@/lib/security/alert-mail';

const digest=(v:string)=>createHash('sha256').update(v).digest();

export async function POST(request:Request) {
 const secret=process.env.MONITOR_COLLECTOR_TOKEN;
 if(!secret)return new Response(null,{status:503});
 if(!timingSafeEqual(digest(request.headers.get('authorization')??''),digest('Bearer '+secret)))return new Response(null,{status:403});
 const db=createAdminClient();
 const timeout=Math.min(10000,Math.max(500,Number(process.env.MONITOR_HEALTH_TIMEOUT_MS)||4000));
 let samplesStored = true;
 async function saveSample(sample: Sample) {
  after(() => exportSample(sample));
  if (!await persistSample(sample)) samplesStored = false;
 }
 await Promise.all([probeDataApi(timeout, saveSample), probeSupabase(timeout, saveSample)]);
 const evaluated=await db.rpc('monitor_evaluate');
 // New incidents (from this run or from pg_cron's evaluation) are emailed to the platform admins.
 const alerts=await dispatchIncidentAlerts(db);
 // Security alerts (202612140007) ride on the same run; their email failures are retried by the next run.
 const securityAlerts=await dispatchSecurityAlerts(db);
 const failed = !samplesStored || evaluated.error || alerts.error || alerts.failed;
 return Response.json({samplesStored,evaluated:!evaluated.error,alerts,securityAlerts},{status:failed?503:200,headers:{'Cache-Control':'no-store'}});
}
