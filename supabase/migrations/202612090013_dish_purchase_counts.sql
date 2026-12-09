-- Dish cards show "N lượt mua" instead of stars (decided 2026-12-09): the number of orders that
-- included the dish. One order counts once however many portions or lines it has. Orders count
-- once paid or completed, never when cancelled or rejected (same basis as the bestseller row).
-- Replaces get_public_dish_ratings (migration 202612090011).

drop function if exists public.get_public_dish_ratings(uuid);

create or replace function public.get_public_dish_purchases(target_store uuid)
returns table (product_id uuid, purchases integer)
language sql
stable
security definer
set search_path = ''
as $$
  select i.product_id, count(distinct o.id)::integer
  from public.orders as o
  join public.order_items as i on i.order_id = o.id and i.store_id = o.store_id
  join public.stores as s on s.id = o.store_id
  where o.store_id = target_store
    and s.status = 'active'
    and i.product_id is not null
    and (o.payment_status = 'paid' or o.status = 'completed')
    and o.status not in ('cancelled', 'rejected')
  group by i.product_id;
$$;

revoke all on function public.get_public_dish_purchases(uuid) from public, anon, authenticated;
grant execute on function public.get_public_dish_purchases(uuid) to anon, authenticated;
