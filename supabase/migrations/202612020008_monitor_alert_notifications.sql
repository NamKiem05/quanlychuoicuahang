-- System monitoring: alerts that reach someone.
--
-- Before: pg_cron ran monitor_evaluate() every minute, but no rule existed, so no incident was ever
-- opened; and an incident was only a row in monitor_incidents that an admin had to open the page
-- to see. After:
--   * default rules (only when no rule exists yet, so rules an admin made are never touched);
--   * each new incident is emailed to the platform admins by /api/monitoring/collect (service role):
--     monitor_claim_notifications() hands out at most 10 incidents at a time with a 5-minute lease,
--     so two collectors running together do not send the same alert twice; a failed send is retried
--     on the next run, at most 5 attempts, and its error is kept for the alerts page;
--   * monitor_alert_recipients(): e-mail addresses of the platform admins.
-- Emails go out only when something calls /api/monitoring/collect on a schedule (see
-- docs/system-monitoring.md); without a scheduler incidents are still recorded and shown.
begin;

alter table public.monitor_incidents
  add column notified_at timestamptz,
  add column notify_attempts integer not null default 0 check (notify_attempts between 0 and 100),
  add column notify_claimed_at timestamptz,
  add column notify_error text check (char_length(notify_error) <= 300);

-- Default rules, tuned for the MVP traffic (few requests: rates and averages over 15 minutes).
insert into public.monitor_rules (name, metric, comparison, threshold, window_minutes, cooldown_minutes, severity)
select v.name, v.metric, 'gt', v.threshold, v.window_minutes, v.cooldown_minutes, v.severity
from (values
  ('Tỷ lệ lỗi API cao (webhook thanh toán, đăng nhập…)', 'api_error_rate', 25::numeric, 15, 60, 'high'),
  ('API phản hồi chậm', 'api_latency', 3000::numeric, 15, 60, 'medium'),
  ('Database phản hồi chậm', 'database_latency', 1500::numeric, 15, 60, 'medium'),
  ('Tác vụ nền (pg_cron) thất bại', 'job_failures', 0::numeric, 10, 60, 'high'),
  ('Dịch vụ bên ngoài không phản hồi', 'service_failures', 2::numeric, 15, 60, 'high')
) as v(name, metric, threshold, window_minutes, cooldown_minutes, severity)
where not exists (select 1 from public.monitor_rules);

-- Incidents to email now: open or acknowledged, never sent, fewer than 5 attempts, not leased by
-- another run in the last 5 minutes. Opened more than a day ago they are left alone (stale).
create function public.monitor_claim_notifications()
returns table(id uuid, created_at timestamptz, observed numeric, status text, attempt integer,
  rule_name text, metric text, comparison text, threshold numeric, window_minutes integer, severity text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with claimed as (
    update public.monitor_incidents i
    set notify_attempts = i.notify_attempts + 1, notify_claimed_at = now()
    where i.id in (
      select c.id from public.monitor_incidents c
      where c.notified_at is null and c.status <> 'resolved' and c.notify_attempts < 5
        and c.created_at > now() - interval '1 day'
        and (c.notify_claimed_at is null or c.notify_claimed_at < now() - interval '5 minutes')
      order by c.created_at
      limit 10
      for update skip locked
    )
    returning i.id, i.created_at, i.observed, i.status, i.notify_attempts, i.rule_id
  )
  select c.id, c.created_at, c.observed, c.status, c.notify_attempts, r.name, r.metric, r.comparison, r.threshold,
    r.window_minutes, r.severity
  from claimed c join public.monitor_rules r on r.id = c.rule_id
  order by c.created_at;
end;
$$;

-- Result of one send: sent (notified_at) or the error, kept for the alerts page.
create function public.monitor_finish_notification(target uuid, error_text text)
returns void language sql security definer set search_path = '' as $$
  update public.monitor_incidents
  set notified_at = case when error_text is null then now() else notified_at end,
      notify_error = left(error_text, 300), notify_claimed_at = null
  where id = target;
$$;

create function public.monitor_alert_recipients()
returns table(email text)
language sql stable security definer set search_path = '' as $$
  select distinct lower(u.email)
  from public.platform_admins a
  join auth.users u on u.id = a.user_id
  where u.email is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until < now());
$$;

revoke all on function public.monitor_claim_notifications(), public.monitor_finish_notification(uuid, text),
  public.monitor_alert_recipients() from public, anon, authenticated;
grant execute on function public.monitor_claim_notifications(), public.monitor_finish_notification(uuid, text),
  public.monitor_alert_recipients() to service_role;

notify pgrst, 'reload schema';
commit;
