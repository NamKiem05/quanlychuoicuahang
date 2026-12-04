'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

/*
 * Keeps the monitoring pages current.
 *  - "Trực tiếp" (default): Supabase Realtime pushes new requests/errors (monitor_samples of kind
 *    api/application) and incident changes; the server page re-renders (router.refresh), at most
 *    once every 5 s, plus a 60 s safety refresh in case the connection drops.
 *    Probe samples (kind database/service) are not listened to: the Database and Infrastructure
 *    pages record one on every render, which would otherwise refresh them in a loop.
 *  - A fixed interval, or off.
 * Paused while the tab is hidden; refreshed at once when it comes back. The choice is remembered.
 */
const choices = [{ value: -1, label: 'Trực tiếp' }, { value: 10, label: 'Mỗi 10 giây' }, { value: 30, label: 'Mỗi 30 giây' }, { value: 60, label: 'Mỗi 1 phút' }, { value: 0, label: 'Tắt' }];
const storageKey = 'growdesk-monitor-refresh';
const minimumGap = 5000;
const clock = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit' });
type Connection = 'connecting' | 'live' | 'failed';

export default function Refresh() {
 const router = useRouter();
 const [mode, setMode] = useState(-1);
 const [updatedAt, setUpdatedAt] = useState<number | null>(null);
 const [connection, setConnection] = useState<Connection>('connecting');
 const [pending, startTransition] = useTransition();
 const lastRefresh = useRef(0);

 useEffect(() => {
  const raw = window.localStorage.getItem(storageKey);
  const saved = Number(raw);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring browser-only state after hydration
  if (raw !== null && choices.some((c) => c.value === saved)) setMode(saved);
 }, []);

 useEffect(() => {
  if (!mode) return;
  let queued: number | undefined;
  const refresh = () => {
   if (document.visibilityState !== 'visible') return;
   lastRefresh.current = Date.now();
   setUpdatedAt(lastRefresh.current);
   startTransition(() => router.refresh());
  };
  // Realtime events can come in bursts (a batch of webhooks): one refresh per 5 s at most.
  const soon = () => {
   if (queued !== undefined) return;
   queued = window.setTimeout(() => { queued = undefined; refresh(); }, Math.max(0, lastRefresh.current + minimumGap - Date.now()));
  };
  const timer = window.setInterval(refresh, (mode === -1 ? 60 : mode) * 1000);
  document.addEventListener('visibilitychange', refresh);

  let dispose = () => {};
  if (mode === -1) {
   const supabase = createClient();
   const channel = supabase.channel('admin-monitoring-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'monitor_samples', filter: 'kind=in.(api,application)' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'monitor_incidents' }, soon)
    .subscribe((status) => setConnection(status === 'SUBSCRIBED' ? 'live' : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' ? 'failed' : 'connecting'));
   dispose = () => { void supabase.removeChannel(channel); };
  }
  return () => {
   window.clearInterval(timer);
   if (queued !== undefined) window.clearTimeout(queued);
   document.removeEventListener('visibilitychange', refresh);
   dispose();
  };
 }, [mode, router]);

 function choose(value: number) {
  setMode(value);
  if (value === -1) setConnection('connecting');
  window.localStorage.setItem(storageKey, String(value));
 }

 const live = mode === -1 && connection === 'live';
 const label = !mode ? 'Đã tắt tự cập nhật'
  : pending ? 'Đang cập nhật…'
   : mode === -1 && connection === 'connecting' ? 'Đang kết nối trực tiếp…'
    : mode === -1 && connection === 'failed' ? 'Mất kết nối trực tiếp · làm mới mỗi phút'
     : updatedAt ? `${live ? 'Trực tiếp · ' : ''}cập nhật lúc ${clock.format(updatedAt)}` : live ? 'Trực tiếp' : 'Tự cập nhật';

 return <span className="mon-live" data-on={mode !== 0 || undefined} data-live={live || undefined} data-failed={(mode === -1 && connection === 'failed') || undefined} data-busy={pending || undefined}>
  <span className="mon-live-dot" aria-hidden="true" />
  <span className="mon-live-text" role="status">{label}</span>
  <label><span className="sr-only">Cách tự cập nhật</span>
   <select value={mode} onChange={(event) => choose(Number(event.target.value))}>
    {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
   </select>
  </label>
 </span>;
}
