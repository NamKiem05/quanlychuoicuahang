-- "Món ăn nổi bật" on the storefront is now a sideways-scrolling row, so it can show up to 8 dishes
-- (was 4). Same body as 202612050001 apart from the limit; re-runnable.
create or replace function public.get_public_store_bestsellers(target_store uuid)
returns uuid[]
language sql stable security definer
set search_path = ''
as $$
  select array(
    select p.id
    from public.orders o
    join public.order_items i on i.order_id = o.id and i.store_id = o.store_id
    join public.products p on p.id = i.product_id and p.store_id = i.store_id
    join public.stores s on s.id = o.store_id
    where o.store_id = target_store
      and s.status = 'active'
      and o.payment_status = 'paid'
      and o.status not in ('cancelled', 'rejected')
      and p.status = 'active'
      and (p.stock_quantity is null or p.stock_quantity > 0)
    group by p.id
    order by sum(i.quantity) desc, p.id
    limit 8
  );
$$;

revoke all on function public.get_public_store_bestsellers(uuid) from public, anon, authenticated;
grant execute on function public.get_public_store_bestsellers(uuid) to anon, authenticated;
