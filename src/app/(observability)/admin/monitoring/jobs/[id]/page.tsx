import Link from 'next/link';
import {notFound} from 'next/navigation';
import {createAdminClient} from '@/lib/supabase/admin';
import {createClient} from '@/lib/supabase/server';
import {monitoringReader} from '@/lib/monitoring/authorize';
import {reviewJob} from '@/app/admin/monitoring/actions';

export default async function Job({params}:{params:Promise<{id:string}>}){
 const client=await createClient();
 await monitoringReader(client);
 const {id}=await params;
 if(!/^\d{1,18}$/.test(id))notFound();
 const [result,permission]=await Promise.all([createAdminClient().rpc('monitor_job_detail',{run_key:id}),client.rpc('is_platform_admin')]);
 if(result.error)throw Error('Không thể đọc lịch sử pg_cron');
 const job=result.data;
 if(!job)notFound();
 return <main className="admin-content"><Link href="/admin/monitoring/jobs">← Background Jobs</Link><h1>Lần chạy {id}</h1><dl><dt>Tác vụ pg_cron</dt><dd>{job.jobid}</dd><dt>Trạng thái</dt><dd>{job.status}</dd><dt>Bắt đầu</dt><dd>{job.start_time}</dd><dt>Kết thúc</dt><dd>{job.end_time??'Chưa kết thúc'}</dd></dl>{job.reviewed_at?<p>Đã xử lý · {job.actor} · {job.reviewed_at}</p>:job.status==='failed'&&permission.data===true&&<form action={reviewJob}><input type="hidden" value={id} name="id"/><button>Đánh dấu đã xử lý</button></form>}</main>;
}
