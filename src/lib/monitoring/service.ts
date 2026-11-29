import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

export type Series = { bucket:string; kind:string; source:string; method:string|null; requests:number; failures:number; successes:number; server_errors:number; mean_ms:number|null; p95_ms:number|null; p99_ms:number|null; last_seen:string };
type HistoryResult = { rows: Series[]; problem?: undefined } | { rows?: undefined; problem: string };

export async function series(hours:number): Promise<HistoryResult> {
 const db=createAdminClient();
 const rows:Series[]=[];
 for(let start=0;;start+=500){
  const {data,error,status}=await db.rpc('monitor_series',{hours}).range(start,start+500);
  if(error){
   const code=/^[A-Z0-9]{3,12}$/.test(error.code)?error.code:String(status);
   if (start>0 && status===416 && error.code==='PGRST103') return {rows};
   let reason='Supabase chưa trả được dữ liệu lịch sử. Anh có thể thử tải lại trang.';
   if(error.code==='PGRST202'||error.code==='42883') reason='API Supabase chưa tìm thấy hàm monitor_series(hours). Kiểm tra migration giám sát và schema cache trên môi trường Test.';
   else if(status===401||status===403||error.code==='42501') reason='Supabase từ chối truy cập lịch sử. Kiểm tra cấu hình service role phía máy chủ và quyền thực thi monitor_series.';
   else if(error.code==='57014') reason='Truy vấn lịch sử quá thời gian chờ. Hãy chọn khoảng thời gian ngắn hơn.';
   return {problem:reason+' (mã '+code+')'};
  }
  rows.push(...data.slice(0,500));
  if(data.length<=500) return {rows};
 }
}

export async function platform(since:string) {
 const db=createAdminClient();
 const queries=[
  ['Tổng cửa hàng',db.from('stores').select('*',{count:'exact',head:true})],
  ['Đang hoạt động',db.from('stores').select('*',{count:'exact',head:true}).eq('status','active')],
  ['Đã đình chỉ',db.from('stores').select('*',{count:'exact',head:true}).eq('status','suspended')],
  ['Cửa hàng mới trong kỳ',db.from('stores').select('*',{count:'exact',head:true}).gte('created_at',since)],
  ['Tổng đơn hàng',db.from('orders').select('*',{count:'exact',head:true})],
  ['Giao dịch chuyển khoản cửa hàng đã nhận',db.from('bank_transfer_webhook_events').select('*',{count:'exact',head:true})],
  ['Giao dịch cửa hàng đối soát không khớp',db.from('bank_transfer_webhook_events').select('*',{count:'exact',head:true}).in('result',['unmatched','account_mismatch','amount_mismatch'])],
  ['Giao dịch gói đã có mã SePay',db.from('merchant_plan_payments').select('*',{count:'exact',head:true}).not('sepay_transaction_id','is',null)],
  ['Thanh toán gói đã duyệt',db.from('merchant_plan_payments').select('*',{count:'exact',head:true}).eq('status','approved')],
  ['Giao diện đã bật',db.from('storefront_template_catalog').select('*',{count:'exact',head:true}).eq('is_enabled',true)],
  ['Giấy phép còn hiệu lực',db.from('storefront_theme_licenses').select('*',{count:'exact',head:true}).is('revoked_at',null)]
 ] as const;
 return Promise.all(queries.map(async ([label,query])=>{const {count,error}=await query;return [label,error?'Không đọc được':String(count??'Chưa xác định')]}));
}
