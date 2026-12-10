-- Plan badge in the dashboard header (2026-12-10): which plan the store runs on now, for every member
-- of the store (owner and staff), in one call. Same choice of plan as merchant_current_plan: the
-- approved period in force now with the highest monthly price, then the latest end.
create or replace function public.store_plan_badge(target_store uuid)
returns table (plan_code text, plan_name text, is_trial boolean, valid_until timestamptz)
language sql
stable
security definer
set search_path to ''
as $function$
  select p.plan, coalesce(sp.name, p.plan), coalesce(p.is_trial, false), p.valid_until
  from public.stores s
  join public.merchant_plan_payments p on p.user_id = s.billing_owner_id
  left join public.service_plans sp on sp.code = p.plan
  where s.id = target_store
    and public.has_store_role(target_store)
    and p.status = 'approved' and p.valid_from <= now() and p.valid_until > now()
  order by p.amount_vnd::numeric / p.period_months desc, p.valid_until desc
  limit 1;
$function$;

revoke all on function public.store_plan_badge(uuid) from public, anon;
grant execute on function public.store_plan_badge(uuid) to authenticated;
