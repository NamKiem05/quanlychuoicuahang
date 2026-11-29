import type { Series } from '@/lib/monitoring/service';

type Bucket={total:number;failed:number;weighted:number};
function trend(rows:Series[],kind:string) {
 const buckets=new Map<string,Bucket>();
 for(const r of rows){
  if(r.kind!==kind)continue;
  const b=buckets.get(r.bucket)??{total:0,failed:0,weighted:0};
  b.total+=r.requests;b.failed+=r.failures;b.weighted+=(r.mean_ms??0)*r.requests;
  buckets.set(r.bucket,b);
 }
 return [...buckets].sort(([a],[b])=>a.localeCompare(b));
}
export function Plot({title,unit,points}:{title:string;unit:string;points:{time:string;value:number}[]}) {
 const max=Math.max(1,...points.map(p=>p.value));
 return <figure><figcaption>{title} · {unit}</figcaption>{points.length?<><div className="monitor-bars">{points.map(p=><i key={p.time} style={{height:Math.max(1,80*p.value/max)}} title={p.time+' · '+p.value.toFixed(1)+' '+unit}/>)}</div><small>{points[0].time.slice(0,16)} — {points[points.length-1].time.slice(0,16)} UTC · cao nhất {Math.max(...points.map(p=>p.value)).toFixed(1)} {unit}</small></>:<p>Chưa có mẫu trong kỳ.</p>}</figure>;
}
export default function Trends({rows}:{rows:Series[]}) {
 const api=trend(rows,'api');
 const db=trend(rows,'database');
 return <div className="monitor-trends"><Plot title="Lượng yêu cầu" unit="request" points={api.map(([time,b])=>({time,value:b.total}))}/><Plot title="API trung bình" unit="ms" points={api.map(([time,b])=>({time,value:b.weighted/b.total}))}/><Plot title="Tỷ lệ lỗi API" unit="%" points={api.map(([time,b])=>({time,value:100*b.failed/b.total}))}/><Plot title="Độ trễ database" unit="ms" points={db.map(([time,b])=>({time,value:b.weighted/b.total}))}/></div>;
}
