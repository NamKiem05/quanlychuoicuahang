import type { Instrumentation } from 'next';

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || context.routeType === 'route') return;
  const { persistSample } = await import('@/lib/monitoring/collector');
  // Keep only build chunk names and line/column offsets; discard messages, URLs and arguments.
  const stack = error instanceof Error ? error.stack ?? '' : '';
  const frames=stack.split('\n').flatMap(line=>{
   const match=line.match(/(?:^|[/\\])([a-zA-Z0-9_-]{1,100}\.m?js:\d{1,8}:\d{1,8})\)?$/);
   return match?[match[1]]:[];
  }).slice(0,12);
  const trace=request.headers.traceparent;
  const id=typeof trace==='string'?trace.match(/^00-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i)?.[1]:undefined;
  const sample={kind:'application' as const,source:context.routePath,status:500};
  const {exportSample}=await import('@/lib/monitoring/adapters');
  await Promise.allSettled([persistSample({...sample,stack_frames:frames,trace_id:id}),exportSample(sample)]);
};
