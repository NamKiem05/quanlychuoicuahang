-- Plan lifecycle for the admin report (decided 2026-12-08): paying accounts, new, back, churn, trial conversion.
--
-- Nothing new is recorded: everything is computed from merchant_plan_payments, whose approved rows keep
-- their period (valid_from, valid_until) and are never deleted (user_id is ON DELETE RESTRICT). So the
-- numbers also exist for past months. There is no "cancel plan" action: a plan ends when it is not
-- renewed, so a cancellation is a churn.
--
-- Rules:
--   * Unit: the billing account (plans belong to the owner's account, not to a store).
--   * Paid time: approved payments that are neither a trial nor an admin grant (same validity filter as
--     get_admin_business_report). Admin grants are counted apart ("grants"), not as paying.
--   * Grace: 7 days. Paid periods with a gap of at most 7 days form one subscription; renewing up to
--     7 days late is a renewal, not churn and return. A subscription that ended less than 7 days ago may
--     still be renewed: it is "pending", not yet churn.
--   * Months are Vietnam calendar months.
--   * Trial conversion: a trial converts when the account pays (paid_at) between the trial start and
--     7 days after the trial end. Trials are grouped by the month they started.
begin;

-- The computation, with "now" as a parameter so tests can pin it. Not callable by clients.
create or replace function public.admin_plan_lifecycle_at(report_month date, now_at timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with params as (
    select interval '7 days' as grace,
      date_trunc('month', report_month)::date as first_month
  ),
  months as (
    select m::date as month_start_date,
      (m::timestamp at time zone 'Asia/Ho_Chi_Minh') as starts,
      ((m + interval '1 month')::timestamp at time zone 'Asia/Ho_Chi_Minh') as ends
    from params, generate_series(params.first_month - interval '11 months', params.first_month, interval '1 month') as m
  ),
  paid as (
    select p.user_id, p.valid_from, p.valid_until
    from public.merchant_plan_payments as p
    where p.status = 'approved' and not p.is_trial and not p.is_admin_grant
      and p.paid_at <= now_at and p.valid_from < p.valid_until
      and (p.upgrade_expires_at is null or p.paid_at < p.upgrade_expires_at)
  ),
  -- Merge each account's paid periods into subscriptions: a new one starts after a gap longer than the grace.
  ordered as (
    select paid.*, max(paid.valid_until) over (partition by paid.user_id order by paid.valid_from, paid.valid_until
      rows between unbounded preceding and 1 preceding) as covered_until
    from paid
  ),
  marked as (
    select ordered.*, sum(case when ordered.covered_until is null or ordered.valid_from > ordered.covered_until + (select grace from params) then 1 else 0 end)
      over (partition by ordered.user_id order by ordered.valid_from, ordered.valid_until) as block_no
    from ordered
  ),
  blocks as (
    select user_id, block_no, min(valid_from) as block_start, max(valid_until) as block_end
    from marked group by user_id, block_no
  ),
  per_month as (
    select months.month_start_date, months.starts, months.ends,
      (select count(distinct b.user_id) from blocks b where b.block_start <= months.starts and b.block_end > months.starts) as paying_start,
      (select count(distinct b.user_id) from blocks b where b.block_start <= least(months.ends, now_at) and b.block_end > least(months.ends, now_at)) as paying_end,
      (select count(*) from blocks b where b.block_no = 1 and b.block_start >= months.starts and b.block_start < months.ends) as new_paid,
      (select count(*) from blocks b where b.block_no > 1 and b.block_start >= months.starts and b.block_start < months.ends) as returned,
      -- Churn of the month: subscriptions running on the 1st that ended in the month, grace over.
      (select count(*) from blocks b where b.block_start <= months.starts and b.block_end > months.starts
         and b.block_end < months.ends and b.block_end + (select grace from params) <= now_at) as churned,
      -- Ended in the month (whenever they started), grace not over yet: may still renew.
      (select count(*) from blocks b where b.block_end >= months.starts and b.block_end < months.ends
         and b.block_end <= now_at and b.block_end + (select grace from params) > now_at) as pending,
      (select count(*) from public.merchant_plan_payments g where g.status = 'approved' and g.is_admin_grant
         and g.paid_at >= months.starts and g.paid_at < months.ends) as grants
    from months
  ),
  trials as (
    select t.user_id, t.valid_from as trial_start, t.valid_until as trial_end,
      exists (
        select 1 from public.merchant_plan_payments as p
        where p.user_id = t.user_id and p.status = 'approved' and not p.is_trial and not p.is_admin_grant
          and p.paid_at <= now_at and p.paid_at >= t.valid_from and p.paid_at <= t.valid_until + (select grace from params)
      ) as converted
    from public.merchant_plan_payments as t
    where t.status = 'approved' and t.is_trial and t.valid_from <= now_at
  ),
  trial_month as (
    select
      count(*) as started,
      count(*) filter (where trials.converted) as converted,
      count(*) filter (where not trials.converted and trials.trial_end + (select grace from params) > now_at) as in_trial,
      count(*) filter (where not trials.converted and trials.trial_end + (select grace from params) <= now_at) as not_converted
    from trials, months
    where months.month_start_date = (select first_month from params)
      and trials.trial_start >= months.starts and trials.trial_start < months.ends
  )
  select jsonb_build_object(
    'month', (select first_month from params),
    'grace_days', 7,
    'current', (select to_jsonb(pm) - 'starts' - 'ends' from per_month pm where pm.month_start_date = (select first_month from params)),
    'months', (select jsonb_agg(to_jsonb(pm) - 'starts' - 'ends' order by pm.month_start_date) from per_month pm),
    'trials', (select to_jsonb(trial_month) from trial_month)
  );
$$;
revoke all on function public.admin_plan_lifecycle_at(date, timestamptz) from public, anon, authenticated;

-- For the admin report page: same permission as the business report.
create or replace function public.get_admin_plan_lifecycle(report_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  current_month date := date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if public.has_platform_permission('reports.view') is not true then raise exception 'not authorized' using errcode = '42501'; end if;
  if report_month is null or date_trunc('month', report_month)::date < date '2010-01-01' or date_trunc('month', report_month)::date > current_month then
    raise exception 'invalid month' using errcode = '22023';
  end if;
  return public.admin_plan_lifecycle_at(report_month, now());
end;
$$;
revoke all on function public.get_admin_plan_lifecycle(date) from public, anon;
grant execute on function public.get_admin_plan_lifecycle(date) to authenticated;

commit;
