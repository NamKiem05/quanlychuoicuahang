-- Dish names of the order behind each published review, for the storefront review cards
-- ("Đã gọi: Phở bò tài, Nước CoCa"). Guests cannot read orders or order_items, so this
-- returns only the names: the menu name when the dish still exists (no option text), else
-- the name saved on the order line. Newest 100 published reviews, like the storefront list.

create or replace function public.get_public_review_dishes(target_store uuid)
returns table (review_id uuid, dishes text[])
language sql
stable
security definer
set search_path = ''
as $$
  with recent as (
    select r.id, r.order_id
    from public.reviews as r
    join public.stores as s on s.id = r.store_id
    where r.store_id = target_store and s.status = 'active' and r.status = 'published'
    order by r.created_at desc
    limit 100
  )
  select recent.id, array_agg(dish.name order by dish.first_at)
  from recent
  join lateral (
    select coalesce(p.name, i.product_name_snapshot) as name, min(i.created_at) as first_at
    from public.order_items as i
    left join public.products as p on p.id = i.product_id and p.store_id = i.store_id
    where i.order_id = recent.order_id
    group by coalesce(p.name, i.product_name_snapshot)
  ) as dish on true
  group by recent.id;
$$;

revoke all on function public.get_public_review_dishes(uuid) from public, anon, authenticated;
grant execute on function public.get_public_review_dishes(uuid) to anon, authenticated;
