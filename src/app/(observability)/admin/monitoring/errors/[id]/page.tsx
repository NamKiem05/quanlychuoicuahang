import { notFound } from 'next/navigation';
import Link from 'next/link';
import { monitoringReader } from '@/lib/monitoring/authorize';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { triageError } from '@/app/admin/monitoring/actions';
export default async function Page({params}:{params:Promise<{id:string}>}){
 const client=await createClient();
 await monitoringReader(client);
 const {data:canManage}=await client.rpc('is_platform_admin');
 const {id}=await params;
 if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) notFound();
 const db=createAdminClient();
 const [issue,history]=await Promise.all([db.from('monitor_errors').select('*').eq('id',id).maybeSingle(),db.from('monitor_error_events').select('id,status,note,actor,created_at').eq('error_id',id).order('created_at',{ascending:false}).limit(100)]);
 if(issue.error||history.error)throw Error('Không thể đọc lịch sử');
 if(!issue.data)notFound();
 const r=issue.data;
 const samples=await db.from('monitor_samples').select('id,environment,created_at,trace_id').eq('source',r.source).eq('kind',r.kind).eq('status',r.http_status).order('created_at',{ascending:false}).limit(10);
 const stack=canManage===true?await db.from('monitor_samples').select('stack_frames').eq('source',r.source).eq('kind',r.kind).eq('status',r.http_status).not('stack_frames','is',null).order('created_at',{ascending:false}).limit(1).maybeSingle():null;
 return <main className="admin-content"><Link href="/admin/monitoring/errors">← Error Monitoring</Link><h1>{r.source} · HTTP {r.http_status}</h1><p>{r.kind} · {r.occurrences} lần · {r.status}</p><p>Từ {r.first_seen} đến {r.last_seen}</p>{canManage===true&&<form className="monitor-controls" action={triageError}><input type="hidden" name="id" value={id}/><label>Trạng thái <select name="status" defaultValue={r.status}>{['new','investigating','resolved','ignored'].map(s=><option key={s}>{s}</option>)}</select></label><label>Ghi chú xử lý (không nhập thông tin bí mật) <input name="note" maxLength={500}/></label><button>Lưu</button></form>}<h2>Mẫu gần nhất</h2>{samples.data?.map(s=><p key={s.id}>{s.created_at} · {s.environment} · ID {s.id}{s.trace_id&&" · Trace "+s.trace_id}</p>)}{canManage===true&&<details><summary>Stack trace đã lọc</summary><pre>{stack?.data?.stack_frames?.join("\n")||"Chưa có khung gọi an toàn để hiển thị."}</pre></details>}<h2>Lịch sử xử lý</h2>{history.data.length?history.data.map(e=><p key={e.id}>{e.created_at} · {e.actor} · {e.status} · {e.note}</p>):<p>Chưa có thay đổi trạng thái.</p>}</main>;
}
