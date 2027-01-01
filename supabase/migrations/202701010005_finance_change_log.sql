-- The data change log (202612140008) is read with system.manage. GrowDesk's own expenses (payroll…) are
-- logged there too, so their rows are shown only to those who also hold finance.view.
begin;

create or replace function public.admin_data_changes(
  p_group text default null, p_store uuid default null, p_actor uuid default null,
  p_offset integer default 0, p_limit integer default 50
)
returns table (
  id bigint, occurred_at timestamptz, table_name text, operation text, row_key text,
  store_id uuid, store_name text, actor_id uuid, actor_email text, changes jsonb, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tables text[] := case p_group
    when 'bank' then array['store_payment_methods']
    when 'menu' then array['products', 'product_options', 'product_option_groups']
    when 'store' then array['stores']
    when 'staff' then array['store_members', 'store_staff_invitations']
    when 'promotions' then array['store_promotions']
    when 'plans' then array['service_plans', 'merchant_plan_payments']
    when 'platform' then array['platform_general_settings', 'platform_email_settings', 'platform_payment_settings']
    when 'finance' then array['platform_expenses', 'platform_recurring_expenses']
    when 'sensitive' then array['store_payment_methods', 'store_members', 'service_plans', 'merchant_plan_payments',
      'platform_general_settings', 'platform_email_settings', 'platform_payment_settings']
  end;
  sees_finance boolean := public.has_platform_permission('finance.view');
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    with filtered as (
      select l.* from public.data_change_log l
      where (tables is null or l.table_name = any (tables))
        and (sees_finance or l.table_name not in ('platform_expenses', 'platform_recurring_expenses'))
        and (p_store is null or l.store_id = p_store)
        and (p_actor is null or l.actor_id = p_actor)
    )
    select f.id, f.occurred_at, f.table_name, f.operation, f.row_key, f.store_id, s.name, f.actor_id, lower(u.email),
      f.changes, count(*) over ()
    from filtered f
    left join public.stores s on s.id = f.store_id
    left join auth.users u on u.id = f.actor_id
    order by f.occurred_at desc, f.id desc
    offset greatest(coalesce(p_offset, 0), 0)
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

notify pgrst, 'reload schema';
commit;
