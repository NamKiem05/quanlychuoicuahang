begin;
create table public.monitor_samples (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 kind text not null check (kind in ('api','application','database','service')),
 source text not null, method text, environment text, stack_frames text[], trace_id text,
 status integer not null check(status between 100 and 599),
 duration_ms integer check(duration_ms >= 0)
);
create index monitor_samples_window on public.monitor_samples(kind,created_at desc);
create index monitor_samples_errors on public.monitor_samples(created_at desc) where status >= 400;
create table public.monitor_rules (
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 100),
 metric text not null check(metric in ('api_error_rate','api_latency','database_latency','service_failures','job_failures','auth_rejections')),
 comparison text not null default 'gt' check(comparison in ('gt','lt')),
 threshold numeric not null check(threshold >= 0), window_minutes integer not null check(window_minutes between 1 and 1440),
 cooldown_minutes integer not null check(cooldown_minutes between 1 and 1440),
 severity text not null check(severity in ('low','medium','high','critical')), enabled boolean not null default true,
 created_at timestamptz not null default now()
);
create table public.monitor_incidents (
 id uuid primary key default gen_random_uuid(), rule_id uuid not null references public.monitor_rules,
 observed numeric not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 status text not null default 'open' check(status in ('open','acknowledged','resolved')), actor uuid
);
create unique index monitor_single_active on public.monitor_incidents(rule_id) where status <> 'resolved';
create index monitor_incidents_history on public.monitor_incidents(rule_id,updated_at desc);
alter table public.monitor_samples enable row level security;
alter table public.monitor_rules enable row level security;
alter table public.monitor_incidents enable row level security;
revoke all on public.monitor_samples,public.monitor_rules,public.monitor_incidents from public,anon,authenticated;
grant select,insert,update,delete on public.monitor_samples,public.monitor_rules,public.monitor_incidents to service_role;

create function public.monitor_evaluate() returns void language plpgsql set search_path='' as $$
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
create function public.monitor_series(hours integer) returns table(bucket timestamptz,kind text, source text, method text,
 requests bigint, failures bigint, server_errors bigint, successes bigint, mean_ms numeric,p95_ms float8,p99_ms float8,last_seen timestamptz)
language sql stable set search_path='' as $$
 select date_bin(case when hours<=6 then interval '5 min' when hours<=24 then interval '1 hour' else interval '1 day' end,
 s.created_at,'2000-01-01'::timestamptz),s.kind,s.source,s.method,count(*),count(*) filter(where s.status>=400),
 count(*) filter(where s.status>=500),count(*) filter(where s.status between 200 and 299),round(avg(s.duration_ms),1),
 percentile_cont(.95) within group(order by s.duration_ms),percentile_cont(.99) within group(order by s.duration_ms),max(s.created_at)
 from public.monitor_samples s where s.created_at>=now()-make_interval(hours=>least(greatest(hours,1),720))
 group by 1,2,3,4 order by 1 desc,2,3,4
$$;
revoke all on function public.monitor_evaluate(),public.monitor_series(integer) from public,anon,authenticated;
grant execute on function public.monitor_evaluate(),public.monitor_series(integer) to service_role;
do $$begin
 if exists(select from pg_extension where extname='pg_cron') then
 perform cron.schedule('growdesk-monitor-alerts','* * * * *','select public.monitor_evaluate()');
 perform cron.schedule('growdesk-monitor-retention','17 2 * * *',$job$delete from public.monitor_samples where created_at<now()-interval '31 days'$job$);
 end if;
end$$;
create table public.monitor_errors (
 id uuid primary key default gen_random_uuid(), source text not null, kind text not null, http_status integer not null,
 occurrences bigint not null default 1, first_seen timestamptz not null, last_seen timestamptz not null,
 status text not null default 'new' check(status in ('new','investigating','resolved','ignored')),
 unique(source,kind,http_status)
);
create index monitor_errors_recent on public.monitor_errors(last_seen desc);
create table public.monitor_error_events (
 id uuid primary key default gen_random_uuid(), error_id uuid not null references public.monitor_errors,
 actor uuid not null, status text not null, note text check(length(note)<=500), created_at timestamptz not null default now()
);
create index monitor_error_history on public.monitor_error_events(error_id,created_at desc);
alter table public.monitor_errors enable row level security;
alter table public.monitor_error_events enable row level security;
revoke all on public.monitor_errors,public.monitor_error_events from public,anon,authenticated;
grant select,insert,update on public.monitor_errors,public.monitor_error_events to service_role;
create function public.monitor_group_error() returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.monitor_errors(source,kind,http_status,first_seen,last_seen)
 values(new.source,new.kind,new.status,new.created_at,new.created_at)
 on conflict(source,kind,http_status) do update set occurrences=public.monitor_errors.occurrences+1,
 last_seen=greatest(public.monitor_errors.last_seen,excluded.last_seen),
 status=case when public.monitor_errors.status='resolved' then 'new' else public.monitor_errors.status end;
 return null;
end$$;
create trigger monitor_error_after_sample after insert on public.monitor_samples for each row when(new.status>=400) execute function public.monitor_group_error();
create function public.monitor_triage(target uuid,new_status text,comment_text text,actor_id uuid) returns void language plpgsql set search_path='' as $$
begin
 update public.monitor_errors set status=new_status where id=target;
 insert into public.monitor_error_events(error_id,actor,status,note) values(target,actor_id,new_status,left(comment_text,500));
end$$;
create function public.monitor_db_stats() returns table(bytes bigint, active_connections bigint)
language sql stable set search_path='' as $$
 select pg_database_size(current_database()),count(*) filter(where state='active') from pg_stat_activity where datname=current_database()
$$;
revoke all on function public.monitor_group_error(),public.monitor_triage(uuid,text,text,uuid),public.monitor_db_stats() from public,anon,authenticated;
grant execute on function public.monitor_triage(uuid,text,text,uuid),public.monitor_db_stats() to service_role;
create function public.monitor_jobs(since_time timestamptz, page_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if to_regclass('cron.job_run_details') is null then return null; end if;
 select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb) into result from (
 select jobid,runid,status,start_time,end_time,round(extract(epoch from (end_time-start_time))*1000) duration_ms
 from cron.job_run_details where start_time>=greatest(since_time,now()-interval '30 days')
 order by start_time desc,runid desc limit 26 offset least(greatest(page_offset,0),250000)
 ) j;
 return result;
end$$;
revoke all on function public.monitor_jobs(timestamptz,integer) from public,anon,authenticated;
grant execute on function public.monitor_jobs(timestamptz,integer) to service_role;
create function public.monitor_job_series(since_time timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if to_regclass('cron.job_run_details') is null then return null; end if;
 select coalesce(jsonb_agg(to_jsonb(j) order by bucket),'[]'::jsonb) into result from (
 select date_trunc('hour',start_time) bucket,count(*) total,count(*) filter(where status='failed') failed,
 count(*) filter(where status='succeeded') completed from cron.job_run_details
 where start_time>=greatest(since_time,now()-interval '30 days') group by 1) j;
 return result;
end$$;
revoke all on function public.monitor_job_series(timestamptz) from public,anon,authenticated;
grant execute on function public.monitor_job_series(timestamptz) to service_role;
create function public.monitor_store_growth(since_time timestamptz,period text) returns table(bucket timestamptz,total bigint)
language sql stable set search_path='' as $$
 select date_trunc(case when period in ('day','week','month') then period else 'day' end,created_at,'Asia/Ho_Chi_Minh'),count(*)
 from public.stores where created_at>=greatest(since_time,now()-interval '30 days') group by 1 order by 1
$$;
revoke all on function public.monitor_store_growth(timestamptz,text) from public,anon,authenticated;
grant execute on function public.monitor_store_growth(timestamptz,text) to service_role;
create function public.monitor_slow_queries() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; schema_name name;
begin
 select n.nspname into schema_name from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pg_stat_statements';
 if schema_name is null then return null; end if;
 execute format('select coalesce(jsonb_agg(to_jsonb(q)),''[]''::jsonb) from
 (select queryid::text as identifier,calls,round(mean_exec_time::numeric,1) as mean_ms
 from %I.pg_stat_statements where dbid=(select oid from pg_database where datname=current_database())
 and calls>0 order by mean_exec_time desc limit 10) q',schema_name) into result;
 return result;
exception when insufficient_privilege or object_not_in_prerequisite_state then return null;
end$$;
revoke all on function public.monitor_slow_queries() from public,anon,authenticated;
grant execute on function public.monitor_slow_queries() to service_role;
create table public.monitor_read_grants (
 user_id uuid primary key references auth.users(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table public.monitor_read_grants enable row level security;
revoke all on public.monitor_read_grants from public,anon,authenticated;
grant select,insert,delete on public.monitor_read_grants to service_role;
create function public.monitor_can_read() returns boolean language sql stable security definer set search_path='' as $$
 select public.is_platform_admin() or (
 public.is_dedicated_platform_account(auth.uid()) and exists (
 select from public.monitor_read_grants g where g.user_id=auth.uid()) and not exists (
 select from public.store_members m where m.user_id=auth.uid()))
$$;
revoke all on function public.monitor_can_read() from public,anon,authenticated;
grant execute on function public.monitor_can_read() to authenticated;
create table public.monitor_job_reviews (
 run_id bigint primary key, actor uuid not null, created_at timestamptz not null default now()
);
alter table public.monitor_job_reviews enable row level security;
revoke all on public.monitor_job_reviews from public,anon,authenticated;
grant select,insert on public.monitor_job_reviews to service_role;
create function public.monitor_job_detail(run_key bigint) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if to_regclass('cron.job_run_details') is null then return null; end if;
 select to_jsonb(j) into result from (
 select d.jobid,d.runid,d.status,d.start_time,d.end_time,r.actor,r.created_at as reviewed_at
 from cron.job_run_details d left join public.monitor_job_reviews r on r.run_id=d.runid
 where d.runid=run_key) j;
 return result;
end$$;
revoke all on function public.monitor_job_detail(bigint) from public,anon,authenticated;
grant execute on function public.monitor_job_detail(bigint) to service_role;
commit;
