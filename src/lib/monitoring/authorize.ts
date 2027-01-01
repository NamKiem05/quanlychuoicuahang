import 'server-only';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { liveSessionStatus } from '@/lib/platform-account';

export async function monitoringReader(client:Awaited<ReturnType<typeof createClient>>) {
 const {data}=await client.auth.getClaims();
 if(!data?.claims?.sub) redirect('/login');
 // Both questions at once (one round trip less); the session decides first.
 const [session,permission]=await Promise.all([liveSessionStatus(client),client.rpc('monitor_can_read')]);
 if(session==='expired')redirect('/login?message=session-expired');
 if(session!=='active')throw Error('Chưa thể xác minh phiên quản trị');
 if(permission.error?.code==='PGRST202'||permission.error?.code==='42883'){
  const admin=await client.rpc('is_platform_admin');
  redirect(admin.data===true && !admin.error ? '/admin/monitoring-setup' : '/admin');
 }
 if(permission.error)throw Error('Chưa thể xác minh quyền giám sát');
 if(permission.data!==true)redirect('/admin');
 return data.claims.sub;
}
