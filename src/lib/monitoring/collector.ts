import 'server-only';
import { after } from 'next/server';
import { exportSample } from './adapters';
import { createAdminClient } from '@/lib/supabase/admin';

export type Sample = { source: string; kind: 'api' | 'database' | 'application' | 'service'; method?: string; status: number; duration_ms?: number; stack_frames?:string[]; trace_id?:string };

export async function persistSample(sample: Sample) {
  try {
    const { error } = await createAdminClient().from('monitor_samples').insert({...sample,environment:process.env.VERCEL_ENV??process.env.NODE_ENV}).abortSignal(AbortSignal.timeout(2500));
    if (!error) return true;
    console.warn('GrowDesk monitoring: sample write failed');
  } catch {
    console.warn('GrowDesk monitoring: collector unavailable');
  }
  return false;
}

export function recordSample(sample: Sample) {
  after(async () => {await Promise.allSettled([persistSample(sample),exportSample(sample)]);});
}

export function monitorRoute<Args extends unknown[]>(source: string, method: string, handler: (...args: Args) => Promise<Response>) {
  return async (...args: Args) => {
    const start = performance.now();
    let status = 500;
    try {
      const response = await handler(...args);
      status = response.status;
      return response;
    } finally {
      recordSample({ kind: 'api', source, method, status, duration_ms: Math.round(performance.now() - start) });
    }
  };
}
