import Link from 'next/link';
import { connection } from 'next/server';
import { requirePlatformAdminAccess } from '@/lib/platform-account';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sections,descriptions,type Section } from '@/lib/monitoring/menu';
import { series,platform } from '@/lib/monitoring/service';
import { redirect } from 'next/navigation';
import { monitoringReader } from '@/lib/monitoring/authorize';
import Refresh from './refresh';
import { infrastructure } from '@/lib/monitoring/infrastructure';
import Trends,{Plot} from './trends';
import MonitoringDashboard from './monitoring-dashboard';
import { saveRule,toggleRule,updateIncident,setMonitoringGrant } from './actions';

export type Filters={hours?:string;q?:string;page?:string};
const limits=[1,6,24,168,720];
const names=['1 giờ','6 giờ','24 giờ','7 ngày','30 ngày'];
const date=(value:string)=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
function Table({cols,rows}:{cols:string[];rows:React.ReactNode[][]}) {
 return rows.length?<div className="monitor-table"><table><thead><tr>{cols.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={i}>{row.map((c,j)=><td key={j}>{c}</td>)}</tr>)}</tbody></table></div>:<p>Chưa có bản ghi phù hợp trong khoảng đã chọn.</p>;
}
type Rule={id:string;name:string;metric:string;comparison:string;threshold:number;window_minutes:number;cooldown_minutes:number;severity:string};
function RuleForm({rule}:{rule?:Rule}){return <form action={saveRule} className="monitor-controls"><input type="hidden" name="id" value={rule?.id??''}/><label>Tên <input name="name" defaultValue={rule?.name} required maxLength={100}/></label><label>Chỉ số <select name="metric" defaultValue={rule?.metric}><option value="api_error_rate">Tỷ lệ lỗi API (%)</option><option value="api_latency">API trung bình (ms)</option><option value="database_latency">Database trung bình (ms)</option><option value="service_failures">Kiểm tra dịch vụ thất bại</option><option value="job_failures">Tác vụ thất bại</option><option value="auth_rejections">Yêu cầu bị từ chối HTTP 401</option></select></label><label>Điều kiện <select name="comparison" defaultValue={rule?.comparison}><option value="gt">Lớn hơn</option><option value="lt">Nhỏ hơn</option></select></label><label>Ngưỡng <input defaultValue={rule?.threshold} type="number" step="any" min="0" name="threshold" required/></label>{[['window','Cửa sổ (phút)',rule?.window_minutes??5],['cooldown','Chờ lặp (phút)',rule?.cooldown_minutes??30]].map(([name,label,value])=><label key={name}>{label} <input type="number" name={String(name)} min={1} max={1440} defaultValue={value} required/></label>)}<label>Mức độ <select name="severity" defaultValue={rule?.severity}>{['low','medium','high','critical'].map(v=><option key={v}>{v}</option>)}</select></label><button>{rule?'Lưu thay đổi':'Tạo quy tắc'}</button></form>}
export async function MonitorPage({section,filters}:{section:Section;filters:Filters}) {
 await connection();
 const client=await createClient();
 await monitoringReader(client);
 if(['security','platform','alerts'].includes(section)) await requirePlatformAdminAccess(client);
 if(section==='overview' && (await client.rpc('is_platform_admin')).data!==true)redirect('/admin/monitoring/api');
 const db=createAdminClient();
 const hours=limits.includes(Number(filters.hours))?Number(filters.hours):24;
 const q=typeof filters.q==='string'?filters.q.trim().slice(0,100):'';
 const page=Math.min(10000,Math.max(1,Math.trunc(Number(filters.page)||1)));
 const since=new Date(new Date().getTime()-hours*3600000).toISOString();
 const start=(page-1)*25;
 let body:React.ReactNode;
 let more=false;
 if(['api','database','overview'].includes(section)){
  const history=await series(hours);
  if(history.problem!==undefined){
   body=<div role="alert"><h2>Chưa tải được lịch sử giám sát</h2><p>{history.problem}</p></div>;
  }else{
  const samples=history.rows.filter(r=>(section==='overview'||r.kind===(section==='api'?'api':'database'))&&r.source.includes(q));
  const api=samples.filter(r=>r.kind==='api');
  const count=api.reduce((n,r)=>n+r.requests,0);
  const failed=api.reduce((n,r)=>n+r.failures,0);
  const totals=new Map<string,number>();
  for(const row of api) totals.set(row.bucket,(totals.get(row.bucket)??0)+row.requests);
  const points=Array.from(totals,([bucket,total])=>({bucket,total})).reverse();
  const peak=Math.max(1,...totals.values());
  more=samples.length>start+25;
  body=<>{section==='overview'&&<><Table cols={['Chỉ số trong kỳ','Giá trị']} rows={[[ 'Yêu cầu API đã ghi nhận',count||'Chưa có mẫu'],['Tỷ lệ HTTP 4xx/5xx',count?(100*failed/count).toFixed(2)+'%':'Chưa có mẫu'],['Phản hồi API trung bình',count?(api.reduce((n,r)=>n+(r.mean_ms??0)*r.requests,0)/count).toFixed(1)+' ms':'Chưa có mẫu']]}/></>}
  {points.length>0&&<figure><figcaption>Lượng yêu cầu theo thời gian</figcaption><div className="monitor-bars">{points.map(p=><i key={p.bucket} style={{height:Math.max(2,80*p.total/peak)}} title={date(p.bucket)+' · '+p.total+' yêu cầu'}/>)}</div></figure>}
  <Table cols={['Cập nhật','Nguồn','Phương thức','Mẫu','2xx','4xx','5xx','TB (ms)','P95 (ms)','P99 (ms)']} rows={samples.slice(start,start+25).map(r=>[date(r.last_seen),r.source,r.method,r.requests,r.successes,r.failures-r.server_errors,r.server_errors,r.mean_ms,r.p95_ms,r.p99_ms])}/></>;
  if(section==='api'){
   const endpoints=new Map<string,{n:number;errors:number;ms:number}>();
   for(const s of api){
    const id=s.method+' '+s.source;
    const item=endpoints.get(id)??{n:0,errors:0,ms:0};
    item.n+=s.requests;item.errors+=s.failures;item.ms+=s.requests*(s.mean_ms??0);endpoints.set(id,item);
   }
   const ranked=[...endpoints];
   body=<><h2>Endpoint có nhiều lỗi nhất</h2><Table cols={['Endpoint','Số lỗi']} rows={ranked.filter(([,i])=>i.errors>0).sort((a,b)=>b[1].errors-a[1].errors).slice(0,10).map(([k,i])=>[k,i.errors])}/><h2>Endpoint phản hồi chậm nhất</h2><Table cols={['Endpoint','Trung bình (ms)']} rows={ranked.sort((a,b)=>b[1].ms/b[1].n-a[1].ms/a[1].n).slice(0,10).map(([k,i])=>[k,(i.ms/i.n).toFixed(1)])}/>{body}</>;
  }
  if(section==='overview'){
   const [active,recent,errors,jobs]=await Promise.all([
    db.from('monitor_incidents').select('id',{count:'exact',head:true}).neq('status','resolved'),
    db.from('monitor_incidents').select('id,status,created_at,actor,monitor_rules(name,severity,metric)').order('created_at',{ascending:false}).limit(8),
    db.from('monitor_samples').select('id',{count:'exact',head:true}).gte('status',400).gte('created_at',new Date(new Date().getTime()-86400000).toISOString()),
    db.rpc('monitor_job_series',{since_time:since})
   ]);
   const jobRows=jobs.data as null|{bucket:string;total:number;failed:number;completed:number}[];
   const latest=samples.find(r=>r.kind==='database');
   const probes=await db.from('monitor_samples').select('source,status,created_at').in('kind',['database','service']).order('created_at',{ascending:false}).limit(80);
   const states=new Map<string,{status:number;created_at:string}>();
   for(const row of probes.data??[])if(!states.has(row.source))states.set(row.source,row);
   const observed=new Date().getTime();
   const fresh=(at:string)=>observed-new Date(at).getTime()<180000;
   const failures=[...states.values()].filter(x=>fresh(x.created_at)&&x.status>=500).length;
   body=<><Table cols={['Trạng thái vận hành','Giá trị']} rows={[
    ['Toàn hệ thống',active.error?'Unknown':active.count?'Có sự cố chưa đóng':'Chưa đủ nguồn để xác nhận toàn hệ thống'],
    ['Cảnh báo chưa đóng',active.count??'Unknown'],['Lỗi đã ghi trong 24 giờ',errors.count??'Unknown'],
    ['Database TB ở nhóm mẫu mới nhất',latest?.mean_ms==null?'Unknown':latest.mean_ms+' ms'],
    ['Lần đo database',latest?date(latest.last_seen):'Chưa có mẫu'],
    ['Dịch vụ lỗi trong các nguồn đo 3 phút gần nhất',[...states.values()].some(x=>fresh(x.created_at))?failures:'Unknown'],
    ['Tác vụ pg_cron thất bại',jobRows?.reduce((n,j)=>n+j.failed,0)??'Unknown']
   ]}/><Trends rows={samples}/><Plot title="Tỷ lệ tác vụ hoàn thành" unit="%" points={(jobRows??[]).filter(j=>j.completed+j.failed>0).map(j=>({time:j.bucket,value:100*j.completed/(j.completed+j.failed)}))}/><h2>Sự cố gần đây</h2><Table cols={['Quy tắc','Phát sinh','Trạng thái','Phụ trách']} rows={(recent.data??[]).map(i=>[Object.values(i.monitor_rules??{}).join(' · '),date(i.created_at),i.status,i.actor??'Chưa giao'])}/>{body}</>;
  }
  if(section==='database'){
   const stats=await db.rpc('monitor_db_stats').maybeSingle<{bytes:number;active_connections:number}>();
   const slow=await db.rpc('monitor_slow_queries');
   body=<><h2>Truy vấn có thời gian trung bình cao nhất</h2>{Array.isArray(slow.data)?<Table cols={['Query ID','Lượt gọi','Trung bình (ms)']} rows={slow.data.map((q:{identifier:string;calls:number;mean_ms:number})=>[q.identifier,q.calls,q.mean_ms])}/>:<p>Chưa có nguồn pg_stat_statements.</p>}<Table cols={['Nguồn PostgreSQL','Giá trị hiện tại']} rows={[['pg_database_size (MiB)',stats.data?(stats.data.bytes/1048576).toFixed(1):'Not Available'],['Kết nối đang hoạt động',stats.data?.active_connections??'Not Available']]}/><h2>Lịch sử độ trễ qua Supabase Data API</h2>{body}</>;
  }
  }
 }else if(section==='services'){
  const history=await db.from('monitor_samples').select('source,status,duration_ms,created_at').in('kind',['service','database']).gte('created_at',since).order('created_at',{ascending:false}).order('id').range(start,start+25);
  if(history.error) throw Error('Không đọc được lịch sử dịch vụ');
  more=history.data.length>25;
  const missing=[['SePay','PAYMENT'],['GHN','SHIPPING'],['Email','EMAIL'],['AI','AI'],['Domain / SSL','DOMAIN']].filter(([,k])=>!process.env['MONITOR_HEALTH_'+k+'_URL']);
  body=<><MonitoringDashboard/>{missing.length>0&&<Table cols={['Dịch vụ','Trạng thái','Nguồn kiểm tra']} rows={missing.map(([v])=>[v,'Unknown','Chưa cấu hình phép đo độc lập'])}/>}<h2>Lịch sử kiểm tra</h2><Table cols={['Thời điểm','Dịch vụ','Mã kết quả','Thời gian (ms)']} rows={history.data.slice(0,25).map(s=>[date(s.created_at),s.source,s.status,s.duration_ms])}/></>;
 }else if(section==='jobs'){
  const {data,error}=await db.rpc('monitor_jobs',{since_time:since,page_offset:start});
  if(error)throw Error('Không đọc được lịch sử pg_cron');
  const jobs=data as null|{jobid:number;runid:number;status:string;start_time:string;end_time:string|null;duration_ms:number|null}[];
  more=(jobs?.length??0)>25;
  body=jobs===null?<p>Chưa có nguồn lịch sử pg_cron trong môi trường này.</p>:<Table cols={['Tác vụ pg_cron','Lần chạy','Trạng thái','Bắt đầu','Kết thúc','Thời gian (ms)']} rows={jobs.slice(0,25).map(j=>[j.jobid,<Link key={j.runid} href={'/admin/monitoring/jobs/'+j.runid}>{j.runid}</Link>,j.status,date(j.start_time),j.end_time&&date(j.end_time),j.duration_ms])}/>;
 }else if(section==='infrastructure'){
  const metrics=await infrastructure(hours);
  body=<><Table cols={['Chỉ số','Giá trị mới nhất','Nguồn dữ liệu']} rows={metrics.map(m=>[m.label,m.points.length?m.points[m.points.length-1].value.toFixed(1)+' '+m.unit:'Not Available',m.state])}/><div className="monitor-trends">{metrics.filter(m=>m.points.length).map(m=><Plot key={m.label} title={m.label} unit={m.unit} points={m.points}/>)}</div></>;
 }else if(section==='platform'){
  const periods=['day','week','month'] as const;
  const growth=await Promise.all(periods.map(period=>db.rpc('monitor_store_growth',{since_time:since,period})));
  body=<><Table cols={['Chỉ số kinh doanh','Giá trị']} rows={await platform(since)}/><div className="monitor-trends">{growth.map((result,i)=><Plot key={i} title={'Cửa hàng mới theo '+['ngày','tuần','tháng'][i]} unit="cửa hàng" points={(result.data??[]).map((r:{bucket:string;total:number})=>({time:r.bucket,value:r.total}))}/>)}</div></>;
 }else if(section==='errors'){
  let query=db.from('monitor_errors').select('id,last_seen,source,kind,http_status,occurrences,status').gte('last_seen',since);
  if(q)query=query.ilike('source','%'+q+'%');
  const {data,error}=await query.order('last_seen',{ascending:false}).order('id').range(start,start+25);
  if(error)throw Error('Không đọc được lỗi');
  more=data.length>25;
  body=<Table cols={['Chi tiết','Gần nhất','Loại','Module','HTTP','Số lần','Trạng thái']} rows={data.slice(0,25).map(r=>[<Link key={r.id} href={'/admin/monitoring/errors/'+r.id}>{r.id}</Link>,date(r.last_seen),r.kind,r.source,r.http_status,r.occurrences,r.status])}/>;
 }else if(section==='security'){
  const {data,error}=await client.from('platform_staff_role_audit').select('id,target_user,actor_id,old_role,new_role,occurred_at').gte('occurred_at',since).order('occurred_at',{ascending:false}).order('id').range(start,start+25);
  if(error)throw Error('Không đọc được audit');
  const rejected=await db.from('monitor_samples').select('id,source,status,created_at').eq('kind','api').in('status',[401,403]).gte('created_at',since).order('created_at',{ascending:false}).order('id').range(start,start+25);
  if(rejected.error)throw Error('Không đọc được lịch sử từ chối truy cập');
  more=data.length>25||rejected.data.length>25;
  body=<><Table cols={['Thay đổi quyền','Người thực hiện','Tài khoản','Quyền trước','Quyền sau']} rows={data.slice(0,25).map(r=>[date(r.occurred_at),r.actor_id,r.target_user,r.old_role,r.new_role])}/><h2>Yêu cầu API bị từ chối</h2><Table cols={['ID','Thời điểm','Đích','HTTP']} rows={rejected.data.slice(0,25).map(r=>[r.id,date(r.created_at),r.source,r.status])}/></>;
 }else{
  const [rules,incidents]=await Promise.all([db.from('monitor_rules').select('*').order('created_at',{ascending:false}).range(start,start+25),db.from('monitor_incidents').select('id,created_at,status,observed,monitor_rules(name,severity)').gte('created_at',since).order('created_at',{ascending:false}).range(start,start+25)]);
  if(rules.error||incidents.error)throw Error('Không đọc được cảnh báo');
  more=rules.data.length>25||incidents.data.length>25;
  body=<><details><summary>Quyền đọc giám sát kỹ thuật</summary><form action={setMonitoringGrant} className="monitor-controls"><label>ID tài khoản quản trị nền tảng <input name="user_id" required/></label><button name="operation" value="grant">Cấp quyền đọc</button><button name="operation" value="revoke">Thu hồi</button></form></details><RuleForm/><Table cols={['Quy tắc','Chỉ số','Ngưỡng','Mức độ','Trạng thái']} rows={rules.data.slice(0,25).map(r=>[<details key={r.id}><summary>{r.name}</summary><RuleForm rule={r as Rule}/></details>,r.metric,(r.comparison==='lt'?'< ':'> ')+r.threshold,r.severity,<form key={r.id} action={toggleRule}><input type="hidden" name="id" value={r.id}/><input type="hidden" name="enabled" value={String(!r.enabled)}/><button>{r.enabled?'Tắt':'Bật'}</button></form>])}/><h2>Lịch sử sự cố</h2><Table cols={['Thời điểm','Quy tắc','Giá trị','Trạng thái','Thao tác']} rows={incidents.data.slice(0,25).map(r=>[date(r.created_at),Object.values(r.monitor_rules??{}).join(' · '),r.observed,r.status,r.status!=='resolved'&&<form key={r.id} action={updateIncident}><input type="hidden" name="id" value={r.id}/><button name="status" value="acknowledged">Tiếp nhận</button><button name="status" value="resolved">Đã xử lý</button></form>])}/></>;
 }
 const href=(p:number)=>'?'+new URLSearchParams({hours:String(hours),q,page:String(p)});
 return <main className="admin-content monitoring-page"><nav><Link href="/admin">Quản trị</Link> / <Link href="/admin/monitoring">Giám sát hệ thống</Link> / {sections[section]}</nav><h1>{sections[section]}</h1><p>{descriptions[section]}</p><form className="monitor-controls"><label>Khoảng thời gian <select name="hours" defaultValue={hours}>{limits.map((v,i)=><option key={v} value={v}>{names[i]}</option>)}</select></label>{['overview','errors','api','database'].includes(section)&&<label>Nguồn <input name="q" defaultValue={q}/></label>}<button>Lọc</button><Refresh/></form><section className="monitoring-panel monitor-body">{body}</section><nav>{page>1&&<Link href={href(page-1)}>← Trang trước </Link>}{more&&<Link href={href(page+1)}> Trang sau →</Link>}</nav></main>;
}
