begin;

-- Small, store-scoped aggregate for the merchant order list.
-- SECURITY INVOKER keeps the caller's table privileges and RLS policies in force.
create or replace function public.get_merchant_order_stats(target_store uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total_orders', count(*),
    'revenue_vnd', coalesce(sum(o.total_vnd) filter (
      where o.payment_status = 'paid'
        and o.status not in ('cancelled', 'rejected')
    ), 0),
    'completed_orders', count(*) filter (where o.status = 'completed'),
    'cancelled_orders', count(*) filter (where o.status in ('cancelled', 'rejected'))
  )
  from public.orders as o
  where o.store_id = target_store
    and public.has_store_role(target_store);
$$;

revoke all on function public.get_merchant_order_stats(uuid) from public, anon;
grant execute on function public.get_merchant_order_stats(uuid) to authenticated;

commit;
