'use server';
import { requirePlatformAdminAccess } from '@/lib/platform-account';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';

export async function setMonitoringGrant(form:FormData) {
 await requirePlatformAdminAccess(await createClient());
 const id=String(form.get('user_id')??'').trim();
 if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))throw Error('ID tài khoản không hợp lệ');
 const db=createAdminClient();
 if(form.get('operation')==='grant'){
  const account=await db.rpc('is_dedicated_platform_account',{target_user:id});
  if(account.error||account.data!==true)throw Error('Chỉ có thể cấp quyền cho tài khoản quản trị chuyên dụng');
 }
 const result=form.get('operation')==='grant'
  ? await db.from('monitor_read_grants').upsert({user_id:id},{onConflict:'user_id',ignoreDuplicates:true})
  : await db.from('monitor_read_grants').delete().eq('user_id',id);
 if(result.error)throw Error('Không thể thay đổi quyền đọc giám sát');
 revalidatePath('/admin/monitoring/alerts');
}
export async function saveRule(form: FormData) {
 await requirePlatformAdminAccess(await createClient());
 const rule = { name: String(form.get('name')??'').trim(), metric: String(form.get('metric')),
 threshold: Number(form.get('threshold')), window_minutes: Number(form.get('window')), cooldown_minutes: Number(form.get('cooldown')), severity: String(form.get('severity')) };
 if (!rule.name || !Number.isFinite(rule.threshold) || rule.threshold < 0) throw Error('Quy tắc không hợp lệ');
 const db=createAdminClient();
 const values={...rule,comparison:String(form.get('comparison')??'gt')};
 const id=form.get('id');
 const result=id?await db.from('monitor_rules').update(values).eq('id',String(id)):await db.from('monitor_rules').insert(values);
 if(result.error) throw Error('Không thể lưu quy tắc');
 revalidatePath('/admin/monitoring/alerts');
}
export async function reviewJob(form:FormData) {
 const actor=await requirePlatformAdminAccess(await createClient());
 const id=String(form.get('id'));
 if(!/^\d{1,18}$/.test(id))throw Error('ID không hợp lệ');
 const db=createAdminClient();
 const job=await db.rpc('monitor_job_detail',{run_key:id});
 if(job.error||job.data?.status!=='failed')throw Error('Chỉ xác nhận tác vụ đã thất bại');
 const result=await db.from('monitor_job_reviews').upsert({run_id:id,actor},{onConflict:'run_id',ignoreDuplicates:true});
 if(result.error)throw Error('Không thể đánh dấu đã xử lý');
 revalidatePath('/admin/monitoring/jobs/'+id);
}
export async function updateIncident(form: FormData) {
 const actor = await requirePlatformAdminAccess(await createClient());
 const status = String(form.get('status'));
 if (!['acknowledged','resolved'].includes(status)) throw Error('Trạng thái không hợp lệ');
 const result = await createAdminClient().from('monitor_incidents').update({status,actor,updated_at:new Date().toISOString()}).eq('id',String(form.get('id'))).neq('status','resolved');
 if(result.error) throw Error('Không thể cập nhật sự cố');
 revalidatePath('/admin/monitoring/alerts');
}
export async function triageError(form: FormData) {
 const actor=await requirePlatformAdminAccess(await createClient());
 const id=String(form.get('id')??'');
 const status=String(form.get('status')??'');
 if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)||!['new','investigating','resolved','ignored'].includes(status))throw Error('Dữ liệu xử lý lỗi không hợp lệ');
 const {error}=await createAdminClient().rpc('monitor_triage',{target:id,new_status:status,comment_text:String(form.get('note')??'').trim().slice(0,500),actor_id:actor});
 if(error) throw Error('Không thể lưu lịch sử xử lý');
 revalidatePath('/admin/monitoring/errors');
 revalidatePath('/admin/monitoring/errors/'+id);
}
export async function toggleRule(form: FormData) {
 await requirePlatformAdminAccess(await createClient());
 const result = await createAdminClient().from('monitor_rules').update({enabled:form.get('enabled')==='true'}).eq('id',String(form.get('id')));
 if(result.error) throw Error('Không thể cập nhật quy tắc');
 revalidatePath('/admin/monitoring/alerts');
}
