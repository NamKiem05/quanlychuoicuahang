-- Background Jobs page: one summary per pg_cron job.
--
-- monitor_jobs (202611260002) lists runs with a bare jobid; the page could not say which task a
-- run belongs to. monitor_job_summary(since_time) returns every scheduled job with its name,
-- schedule and active flag (cron.job), and for the period: runs, failures, mean and longest
-- duration, the latest run, and the message of the latest failure (cut to 300 characters).
-- Like the other monitor_* readers it is security definer and only callable by service_role;
-- it returns null where pg_cron is not installed.
begin;

create function public.monitor_job_summary(since_time timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if to_regclass('cron.job') is null or to_regclass('cron.job_run_details') is null then return null; end if;
  execute $q$
    select coalesce(jsonb_agg(to_jsonb(s) order by s.jobid), '[]'::jsonb) from (
      select j.jobid, j.jobname, j.schedule, j.active,
        count(d.runid) as runs,
        count(d.runid) filter (where d.status = 'failed') as failed,
        round(avg(extract(epoch from (d.end_time - d.start_time)) * 1000)::numeric, 1) as avg_ms,
        round(max(extract(epoch from (d.end_time - d.start_time)) * 1000)::numeric, 1) as max_ms,
        max(d.start_time) as last_start,
        (select l.status from cron.job_run_details l where l.jobid = j.jobid order by l.start_time desc limit 1) as last_status,
        (select left(f.return_message, 300) from cron.job_run_details f
          where f.jobid = j.jobid and f.status = 'failed' order by f.start_time desc limit 1) as last_error
      from cron.job j
      left join cron.job_run_details d on d.jobid = j.jobid and d.start_time >= greatest($1, now() - interval '30 days')
      group by j.jobid, j.jobname, j.schedule, j.active
    ) s
  $q$ into result using since_time;
  return result;
exception when insufficient_privilege then return null;
end;
$$;
revoke all on function public.monitor_job_summary(timestamptz) from public, anon, authenticated;
grant execute on function public.monitor_job_summary(timestamptz) to service_role;

commit;
