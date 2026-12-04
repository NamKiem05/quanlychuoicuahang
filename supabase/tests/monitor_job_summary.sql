-- Run only on GrowDesk Test after 202612040003_monitor_job_summary.sql; everything is rolled back.
-- Checks: service_role gets one entry per pg_cron job with the expected fields; signed-in users
-- cannot call the function.
begin;

set local role service_role;
do $$
declare summary jsonb; jobs integer;
begin
  summary := public.monitor_job_summary(now() - interval '24 hours');
  if to_regclass('cron.job') is null then
    if summary is not null then raise exception '1: expected null without pg_cron'; end if;
    return;
  end if;
  if jsonb_typeof(summary) <> 'array' then raise exception '1: expected an array, got %', summary; end if;
  execute 'select count(*) from cron.job' into jobs;
  if jsonb_array_length(summary) <> jobs then raise exception '1: % entries for % jobs', jsonb_array_length(summary), jobs; end if;
  if jobs > 0 and not (summary -> 0 ?& array['jobid', 'jobname', 'schedule', 'active', 'runs', 'failed', 'avg_ms', 'last_start', 'last_status', 'last_error']) then
    raise exception '1: missing fields in %', summary -> 0;
  end if;
end $$;
reset role;

set local role authenticated;
do $$
declare refused boolean := false;
begin
  begin perform public.monitor_job_summary(now()); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '2: authenticated called monitor_job_summary'; end if;
end $$;
reset role;

select 'monitor_job_summary: all checks passed' as result;
rollback;
