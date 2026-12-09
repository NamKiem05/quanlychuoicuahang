-- Dish stars come from order reviews: a review's rating counts for every dish in that order
-- (a 5-star order gives each of its dishes 5 stars). A dish ordered on several lines of one
-- order counts once. Only published reviews of active stores count.
-- Replaces the "N khách khen ngon" count (get_public_dish_likes, migration 202612090010).

drop function if exists public.get_public_dish_likes(uuid);

create or replace function public.get_public_dish_ratings(target_store uuid)
returns table (product_id uuid, rating numeric, reviews integer)
language sql
stable
security definer
set search_path = ''
as $$
  select dish.product_id, round(avg(r.rating), 1), count(*)::integer
  from public.reviews as r
  join public.stores as s on s.id = r.store_id
  join lateral (
    select distinct i.product_id
    from public.order_items as i
    where i.order_id = r.order_id and i.product_id is not null
  ) as dish on true
  where r.store_id = target_store and s.status = 'active' and r.status = 'published'
  group by dish.product_id;
$$;

revoke all on function public.get_public_dish_ratings(uuid) from public, anon, authenticated;
grant execute on function public.get_public_dish_ratings(uuid) to anon, authenticated;
