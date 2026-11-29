import 'server-only';

// PromQL expressions are supplied by the operator for the specific GrowDesk deployment.
const metrics=[
 ['CPU','CPU','%'],['RAM','MEMORY','%'],['Ổ đĩa','DISK','%'],
 ['Lưu lượng mạng','NETWORK','B/s'],['Uptime','UPTIME','s']
] as const;

export async function infrastructure(hours:number) {
 return Promise.all(metrics.map(async ([label,key,unit])=>{
  const base=process.env.MONITOR_PROMETHEUS_URL;
  const query=process.env['MONITOR_PROMQL_'+key];
  const empty={label,unit,points:[] as {time:string;value:number}[]};
  if(!base||!query)return {...empty,state:'Not Available · chưa cấu hình Prometheus'};
  try {
   const endpoint=new URL('api/v1/query_range',base.replace(/\/?$/,'/'));
   const end=Math.floor(Date.now()/1000);
   endpoint.search=new URLSearchParams({query,start:String(end-hours*3600),end:String(end),step:String(Math.max(60,Math.ceil(hours*3600/120)))}).toString();
   const token=process.env.MONITOR_PROMETHEUS_TOKEN;
   const response=await fetch(endpoint,{cache:'no-store',redirect:'error',headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(4000)});
   if(!response.ok)throw Error();
   const data=await response.json();
   if(data.status!=='success'||data.data?.result?.length!==1)return {...empty,state:'Không xác định · cần một chuỗi dữ liệu'};
   const pairs:unknown=data.data.result[0].values;
   if(!Array.isArray(pairs))throw Error();
   const points=pairs.flatMap(pair=>Array.isArray(pair)&&Number.isFinite(Number(pair[0]))&&Number.isFinite(Number(pair[1]))?[{time:new Date(Number(pair[0])*1000).toISOString(),value:Number(pair[1])}]:[]);
   return {...empty,points,state:points.length?'Prometheus':'Chưa có mẫu'};
  } catch{return {...empty,state:'Không đọc được Prometheus'};}
 }));
}
