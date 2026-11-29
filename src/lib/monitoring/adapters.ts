export type SafeSample={source:string;kind:string;status:number;duration_ms?:number;method?:string};
export type MonitoringAdapter=(sample:SafeSample)=>void|Promise<void>;
const host=globalThis as typeof globalThis & {growdeskMonitoringAdapters?:Set<MonitoringAdapter>};

export function registerMonitoringAdapter(adapter:MonitoringAdapter) {
 const adapters=host.growdeskMonitoringAdapters??=new Set();
 adapters.add(adapter);
 return ()=>adapters.delete(adapter);
}

export function sentryAdapter(sdk:{captureMessage:(message:string,context:{level:'error';tags:Record<string,string>})=>unknown}):MonitoringAdapter {
 return sample=>{if(sample.status>=500)sdk.captureMessage('GrowDesk server error',{level:'error',tags:{route:sample.source,kind:sample.kind,status:String(sample.status)}});};
}

export function otelAdapter(meter:{
 createCounter:(name:string)=>{add:(n:number,attributes:Record<string,string>)=>void};
 createHistogram:(name:string,options:{unit:string})=>{record:(n:number,attributes:Record<string,string>)=>void};
}):MonitoringAdapter {
 const count=meter.createCounter('growdesk.monitor.events');
 const latency=meter.createHistogram('growdesk.monitor.duration',{unit:'ms'});
 return sample=>{
  const attributes={source:sample.source,kind:sample.kind,status:String(sample.status)};
  count.add(1,attributes);
  if(sample.duration_ms!==undefined)latency.record(sample.duration_ms,attributes);
 };
}

export async function exportSample(sample:SafeSample) {
 await Promise.allSettled(Array.from(host.growdeskMonitoringAdapters??[],async adapter=>adapter(sample)));
}
