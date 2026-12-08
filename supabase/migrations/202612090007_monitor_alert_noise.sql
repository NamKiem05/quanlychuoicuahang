-- Fewer false alarms from the API rules when there is little traffic (prod, 2026-12-07: one rejected
-- webhook call was a "100% error rate" incident, one slow confirmation email an "API slow" incident).
--
-- api_error_rate: only 5xx counts as an error. 4xx answers (a webhook with a wrong key, an invalid
--   order form, rate limiting) are the system refusing correctly; 401s stay visible in auth_rejections.
-- api_error_rate and api_latency: judged only on at least 5 requests in the window, so one request
--   cannot raise an incident. Exception: 3 or more 5xx answers in the window still raise the error-rate
--   incident however few requests there were, so a payment webhook failing repeatedly at a quiet hour
--   is not missed.
-- Other metrics are unchanged. Still security definer, callable only by service_role (202612070001).
begin;
create or replace function public.monitor_evaluate() returns void language plpgsql security definer set search_path='' as $$
declare
 rule public.monitor_rules; value numeric; requests integer; server_errors integer;
 min_requests constant integer := 5; min_server_errors constant integer := 3;
begin
 if not pg_try_advisory_xact_lock(20261126,2) then return; end if;
 for rule in select * from public.monitor_rules where enabled loop
  select case when rule.metric='api_error_rate' then 100.0*count(*) filter(where status>=500)/nullif(count(*),0)
   else avg(duration_ms) end, count(*), count(*) filter(where status>=500)
   into value, requests, server_errors from public.monitor_samples
   where kind=case when rule.metric='database_latency' then 'database' else 'api' end
   and created_at>=now()-make_interval(mins=>rule.window_minutes);
  if rule.metric='api_latency' and requests<min_requests then
   value:=null;
  elsif rule.metric='api_error_rate' and requests<min_requests and server_errors<min_server_errors then
   value:=null;
  elsif rule.metric='job_failures' then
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
