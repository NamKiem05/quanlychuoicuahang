import 'server-only';

// PromQL expressions are supplied by the operator for the specific GrowDesk deployment.
const metrics=[
 ['CPU','CPU','%'],['RAM','MEMORY','%'],['Ổ đĩa','DISK','%'],
 ['Lưu lượng mạng','NETWORK','B/s'],['Uptime','UPTIME','s']
] as const;

export async function infrastructure(hours:number) {
 const end=Math.floor(Date.now()/1000);
 const step=Math.max(60,Math.ceil(hours*3600/120));
 const count=Math.floor(hours*3600/step)+1;
 const start=end-(count-1)*step;
 const timestamps=Array.from({length:count},(_,index)=>start+index*step);
 return Promise.all(metrics.map(async ([label,key,unit])=>{
  const base=process.env.MONITOR_PROMETHEUS_URL;
  const query=process.env['MONITOR_PROMQL_'+key];
  const empty={label,unit,points:[] as {time:string;value:number|null}[],latest:null};
  if(!base||!query)return {...empty,state:'Not Available · chưa cấu hình Prometheus'};
  try {
   const endpoint=new URL('api/v1/query_range',base.replace(/\/?$/,'/'));
   endpoint.search=new URLSearchParams({query,start:String(start),end:String(end),step:String(step)}).toString();
   const token=process.env.MONITOR_PROMETHEUS_TOKEN;
   const response=await fetch(endpoint,{cache:'no-store',redirect:'error',headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(4000)});
   if(!response.ok)throw Error();
   const data=await response.json();
   const result=data.data?.result;
   if(data.status!=='success'||!Array.isArray(result))throw Error();
   if(!result.length)return {...empty,state:'Chưa có mẫu'};
   if(result.length!==1)return {...empty,state:'Cần truy vấn trả về đúng một chuỗi dữ liệu'};
   const pairs:unknown=result[0].values;
   if(!Array.isArray(pairs))throw Error();
   const samples=new Map<number,number>();
   for(const pair of pairs){
    if(!Array.isArray(pair)||typeof pair[0]!=='number'||typeof pair[1]!=='string'||!pair[1].trim())continue;
    const value=Number(pair[1]);
    if(Number.isFinite(value))samples.set(pair[0],value);
   }
   const points=timestamps.map(time=>({time:new Date(time*1000).toISOString(),value:samples.get(time)??null}));
   const latest=points.findLast(point=>point.value!==null)??null;
   return {...empty,points,latest,state:latest?'Prometheus':'Chưa có mẫu'};
  } catch{return {...empty,state:'Không đọc được Prometheus'};}
 }));
}
