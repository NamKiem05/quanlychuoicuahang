import 'server-only';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { recordSample, type Sample } from './collector';

type SaveSample = (sample: Sample) => void | Promise<void>;

export async function probeSupabase(timeout:number, saveSample: SaveSample = recordSample) {
 const {url,publishableKey}=getSupabaseEnv();
 const checks=[{name:'Auth',url:new URL('/auth/v1/health',url).href,internal:true},{name:'Storage',url:new URL('/storage/v1/status',url).href,internal:true}];
 for(const [name,key] of [['SePay','PAYMENT'],['GHN','SHIPPING'],['Email','EMAIL'],['AI','AI'],['Domain / SSL','DOMAIN']]){
  const endpoint=process.env['MONITOR_HEALTH_'+key+'_URL'];
  if(endpoint)checks.push({name,url:endpoint,internal:false});
 }
 return Promise.all(checks.map(async ({name,url:target,internal})=>{
  const start=performance.now();
  let status=503;
  let state='Unknown';
  try {
   const response=await fetch(target,{method:internal?'GET':'HEAD',headers:internal?{apikey:publishableKey}:{},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeout)});
   status=response.status;
   state=response.ok?(performance.now()-start>timeout*0.75?'Degraded':'Operational'):status>=500?'Major Outage':'Unknown';
  } catch { state='Unknown'; }
  const duration=Math.round(performance.now()-start);
  await saveSample({kind:'service',source:name,status,duration_ms:duration});
  return {name,state,duration};
 }));
}

/** Times one read through the Supabase Data API (service role) and records it like the other probes. */
export async function probeDataApi(timeout:number, saveSample: SaveSample = recordSample) {
 const start=performance.now();
 const result=await createAdminClient().from('stores').select('id').limit(1).abortSignal(AbortSignal.timeout(timeout));
 const duration=Math.round(performance.now()-start);
 await saveSample({kind:'database',source:'Supabase Data API',status:result.error?503:200,duration_ms:duration});
 return {name:'Data API',state:result.error?'Major Outage':duration>timeout*0.75?'Degraded':'Operational',duration};
}
