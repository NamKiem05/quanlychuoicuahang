-- Run only on GrowDesk Test after 202612040002_monitor_realtime.sql; everything is rolled back.
-- Checks: both tables are published for Realtime; a platform admin can read samples and incidents
-- (what Realtime uses to decide who gets events); a regular user reads nothing and cannot write.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('91000000-0000-4000-8000-000000000001', 'live-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('91000000-0000-4000-8000-000000000002', 'live-user@example.invalid', now(), '{}', '{}');
insert into public.platform_admins (user_id) values ('91000000-0000-4000-8000-000000000001');
insert into public.monitor_samples (id, kind, source, method, status, duration_ms) values
  ('92000000-0000-4000-8000-000000000001', 'api', '/api/webhooks/sepay', 'POST', 200, 42);

do $$
begin
  if (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename in ('monitor_samples', 'monitor_incidents')) <> 2 then
    raise exception '1: tables not published for Realtime';
  end if;
end $$;

-- 2. A platform admin reads samples and incidents.
set local role authenticated;
set local request.jwt.claims = '{"sub":"91000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
begin
  if not exists (select 1 from public.monitor_samples where id = '92000000-0000-4000-8000-000000000001') then raise exception '2: admin cannot read samples'; end if;
  perform 1 from public.monitor_incidents limit 1;
end $$;
reset role;

-- 3. A regular user reads nothing and cannot write.
set local role authenticated;
set local request.jwt.claims = '{"sub":"91000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$
declare refused boolean := false;
begin
  if exists (select 1 from public.monitor_samples) then raise exception '3: regular user read samples'; end if;
  if exists (select 1 from public.monitor_incidents) then raise exception '3: regular user read incidents'; end if;
  begin
    insert into public.monitor_samples (kind, source, status) values ('api', '/fake', 200);
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception '3: regular user wrote a sample'; end if;
end $$;
reset role;

select 'monitor_realtime: all checks passed' as result;
rollback;
