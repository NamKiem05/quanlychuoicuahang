-- Public "Bán chạy" ranking for the customer app: how many orders each active store sold in the
-- last 30 days, so a store that sells well now ranks above one that only sold a lot long ago.
-- Counts only, never order rows. An order counts like in get_public_store_bestsellers
-- (202612090008): paid, and not cancelled or rejected. Callable without signing in, like the other
-- storefront functions; at most 500 stores per call. Uses orders_store_created_idx.
begin;

create function public.get_public_store_sales(p_store_ids uuid[])
returns table (store_id uuid, order_count bigint)
language sql stable security definer set search_path = '' as $$
  select o.store_id, count(*)
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.store_id = any ((coalesce(p_store_ids, '{}'::uuid[]))[1:500])
    and o.created_at >= now() - interval '30 days'
    and s.status = 'active'
    and o.payment_status = 'paid'
    and o.status not in ('cancelled', 'rejected')
  group by o.store_id;
$$;

revoke all on function public.get_public_store_sales(uuid[]) from public, anon, authenticated;
grant execute on function public.get_public_store_sales(uuid[]) to anon, authenticated;

commit;
-- Rollback: drop function public.get_public_store_sales(uuid[]);
