-- monitor_evaluate() ran as the caller. pg_cron calls it as postgres, but POST /api/monitoring/collect
-- calls it as service_role, which has no USAGE on schema cron on Supabase. The job_failures rule reads
-- cron.job_run_details, so every collector call failed with "permission denied for schema cron"
-- and the route answered 503 with evaluated:false.
-- Like the other monitor_* readers of cron (monitor_jobs, monitor_job_series), the function is now
-- security definer and stays callable only by service_role. Body unchanged.
begin;
create or replace function public.monitor_evaluate() returns void language plpgsql security definer set search_path='' as $$
declare rule public.monitor_rules; value numeric;
begin
 if not pg_try_advisory_xact_lock(20261126,2) then return; end if;
 for rule in select * from public.monitor_rules where enabled loop
  select case when rule.metric='api_error_rate' then 100.0*count(*) filter(where status>=400)/nullif(count(*),0)
   else avg(duration_ms) end into value from public.monitor_samples
   where kind=case when rule.metric='database_latency' then 'database' else 'api' end
   and created_at>=now()-make_interval(mins=>rule.window_minutes);
  if rule.metric='job_failures' then
   value:=null;
   if to_regclass('cron.job_run_details') is not null then
    select count(*) filter(where status='failed') into value from cron.job_run_details
    where start_time>=now()-make_interval(mins=>rule.window_minutes);
   end if;
  elsif rule.metric in ('service_failures','auth_rejections') then
   select case when count(*)=0 then null else count(*) filter(where
     (rule.metric='service_failures' and status>=400) or (rule.metric='auth_rejections' and status=401)) end
   into value from public.monitor_samples where kind=case when rule.metric='service_failures' then 'service' else 'api' end
   and created_at>=now()-make_interval(mins=>rule.window_minutes);
  end if;
  if (case when rule.comparison='gt' then value>rule.threshold else value<rule.threshold end) and not exists(select 1 from public.monitor_incidents where rule_id=rule.id
    and (status<>'resolved' or updated_at>now()-make_interval(mins=>rule.cooldown_minutes))) then
   insert into public.monitor_incidents(rule_id,observed) values(rule.id,value) on conflict do nothing;
  end if;
 end loop;
end $$;
revoke all on function public.monitor_evaluate() from public,anon,authenticated;
grant execute on function public.monitor_evaluate() to service_role;
commit;
