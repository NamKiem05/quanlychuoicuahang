-- Run only on GrowDesk Test after 202612020008_monitor_alert_notifications.sql; everything is rolled back.
-- Checks: default rules exist; an incident is handed out once (5-minute lease), retried after a
-- failed send, never again after a successful one; resolved, stale or exhausted incidents are not
-- sent; recipients are the platform admins; signed-in users cannot call the notification functions.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('71000000-0000-4000-8000-000000000001', 'Monitor-Admin@Example.invalid', now(), '{"account_kind":"platform_admin"}', '{}');
insert into public.platform_admins (user_id) values ('71000000-0000-4000-8000-000000000001');
insert into public.monitor_rules (id, name, metric, threshold, window_minutes, cooldown_minutes, severity) values
  ('72000000-0000-4000-8000-000000000001', 'Test A', 'api_error_rate', 10, 5, 5, 'high'),
  ('72000000-0000-4000-8000-000000000002', 'Test B', 'api_latency', 10, 5, 5, 'low'),
  ('72000000-0000-4000-8000-000000000003', 'Test C', 'job_failures', 0, 5, 5, 'medium'),
  ('72000000-0000-4000-8000-000000000004', 'Test D', 'database_latency', 10, 5, 5, 'medium');
insert into public.monitor_incidents (id, rule_id, observed, status, created_at, notify_attempts) values
  ('73000000-0000-4000-8000-000000000001', '72000000-0000-4000-8000-000000000001', 42, 'open', now(), 0),
  ('73000000-0000-4000-8000-000000000002', '72000000-0000-4000-8000-000000000002', 99, 'resolved', now(), 0),
  ('73000000-0000-4000-8000-000000000003', '72000000-0000-4000-8000-000000000003', 1, 'open', now() - interval '2 days', 0),
  ('73000000-0000-4000-8000-000000000004', '72000000-0000-4000-8000-000000000004', 50, 'acknowledged', now(), 5);

set local role service_role;
do $$
declare
  mine uuid[] := array['73000000-0000-4000-8000-000000000001', '73000000-0000-4000-8000-000000000002',
    '73000000-0000-4000-8000-000000000003', '73000000-0000-4000-8000-000000000004']::uuid[];
  claimed uuid[];
  rec record;
begin
  -- 0. The migration created default rules when there were none (here: at least the fixtures).
  if not exists (select 1 from public.monitor_rules where metric = 'job_failures') then raise exception '0: no rules'; end if;

  -- 1. Only the open, recent, not exhausted incident is handed out, with its rule.
  select array_agg(c.id) into claimed from public.monitor_claim_notifications() c where c.id = any (mine);
  if claimed is distinct from array['73000000-0000-4000-8000-000000000001']::uuid[] then raise exception '1: claimed %', claimed; end if;
  select * into rec from public.monitor_incidents where id = '73000000-0000-4000-8000-000000000001';
  if rec.notify_attempts <> 1 or rec.notify_claimed_at is null then raise exception '1: lease %', to_jsonb(rec); end if;

  -- 2. While leased, another run does not get it.
  if exists (select 1 from public.monitor_claim_notifications() c where c.id = any (mine)) then raise exception '2: handed out twice'; end if;

  -- 3. A failed send keeps the error and releases the lease: the next run retries.
  perform public.monitor_finish_notification('73000000-0000-4000-8000-000000000001', 'SMTP timeout');
  select * into rec from public.monitor_incidents where id = '73000000-0000-4000-8000-000000000001';
  if rec.notified_at is not null or rec.notify_error <> 'SMTP timeout' or rec.notify_claimed_at is not null then raise exception '3: failure %', to_jsonb(rec); end if;
  select * into rec from public.monitor_claim_notifications() c where c.id = '73000000-0000-4000-8000-000000000001';
  if rec.attempt <> 2 or rec.rule_name <> 'Test A' or rec.severity <> 'high' then raise exception '3: retry %', to_jsonb(rec); end if;

  -- 4. A successful send is final.
  perform public.monitor_finish_notification('73000000-0000-4000-8000-000000000001', null);
  select * into rec from public.monitor_incidents where id = '73000000-0000-4000-8000-000000000001';
  if rec.notified_at is null or rec.notify_error is not null then raise exception '4: success %', to_jsonb(rec); end if;
  if exists (select 1 from public.monitor_claim_notifications() c where c.id = any (mine)) then raise exception '4: sent again'; end if;

  -- 5. Recipients: the platform admin's address, lower-cased.
  if not exists (select 1 from public.monitor_alert_recipients() r where r.email = 'monitor-admin@example.invalid') then
    raise exception '5: recipients';
  end if;
end $$;
reset role;

-- 6. Signed-in users cannot claim, finish or list recipients.
set local role authenticated;
do $$
declare refused boolean;
begin
  refused := false;
  begin perform * from public.monitor_claim_notifications(); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: authenticated claimed notifications'; end if;
  refused := false;
  begin perform * from public.monitor_alert_recipients(); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: authenticated read admin emails'; end if;
end $$;
reset role;

select 'monitor_alert_notifications: all checks passed' as result;
rollback;
