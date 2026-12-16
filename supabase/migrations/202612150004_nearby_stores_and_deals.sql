-- Nearby lists for the customer app: stores and discounted dishes around the customer, nearest
-- first, so the app no longer loads the first 100 stores by name and filters them on the phone.
--
-- * store_open_now(accepts_orders, order_hours): whether a store takes orders right now, with the
--   rule enforce_store_order_hours applies (Vietnam time, windows from store_order_day_windows, a
--   window past midnight still counts the next day, no schedule = always open).
-- * get_nearby_stores(lat, lng, radius_m, limit): active stores with a location within the radius,
--   nearest first, with their distance in metres (public.distance_m, haversine). Open and closed stores both: the app decides
--   what to show.
-- * get_nearby_deals(lat, lng, radius_m, limit): active dishes whose sale price is below the
--   regular price, in open stores within the radius, in stock, without variants (a sale price does
--   not apply to dishes with variants, as on the web). Biggest discount first, then nearest.
--
-- All SECURITY INVOKER: the caller's row level security and column grants decide what is visible,
-- exactly as when reading stores and products directly. The radius is kept between 100 m and
-- 50 km (default 7 km), the limit between 1 and 200.
begin;

create function public.store_open_now(p_accepts boolean, p_hours jsonb)
returns boolean language sql stable set search_path = '' as $$
  with t as (
    select
      extract(dow from clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::integer as weekday,
      (extract(hour from clock_timestamp() at time zone 'Asia/Ho_Chi_Minh') * 60
        + extract(minute from clock_timestamp() at time zone 'Asia/Ho_Chi_Minh'))::integer as minute
  )
  select coalesce(p_accepts, false) and (
    p_hours is null
    or jsonb_typeof(p_hours) <> 'array'
    or exists (
      select 1 from t, public.store_order_day_windows(p_hours -> t.weekday) w
      where w.opens <= t.minute and (w.opens > w.closes or t.minute < w.closes)
    )
    or exists (
      select 1 from t, public.store_order_day_windows(p_hours -> ((t.weekday + 6) % 7)) w
      where w.opens > w.closes and t.minute < w.closes
    )
  )
  from t;
$$;

create function public.get_nearby_stores(
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 7000,
  p_limit integer default 100
)
returns table (store_id uuid, distance_m double precision)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select least(greatest(coalesce(p_radius_m, 7000), 100), 50000)::double precision as radius,
           least(greatest(coalesce(p_limit, 100), 1), 200) as cap
  ),
  near as (
    select s.id, public.distance_m(p_lat, p_lng, s.latitude::double precision,
                                   s.longitude::double precision) as d
    from public.stores s, q
    where p_lat between -90 and 90 and p_lng between -180 and 180
      and s.status = 'active'
      and s.latitude is not null and s.longitude is not null
      -- Cheap box first: 1 degree of latitude is about 111 km.
      and s.latitude between p_lat - q.radius / 111000 and p_lat + q.radius / 111000
  )
  select near.id, near.d
  from near, q
  where near.d <= q.radius
  order by near.d
  limit (select cap from q);
$$;

create function public.get_nearby_deals(
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 7000,
  p_limit integer default 12
)
returns table (
  product_id uuid,
  store_id uuid,
  name text,
  image_url text,
  price_vnd bigint,
  sale_price_vnd bigint,
  distance_m double precision
)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.store_id, p.name::text, p.image_url::text, p.price_vnd::bigint,
         p.sale_price_vnd::bigint, n.distance_m
  from public.get_nearby_stores(p_lat, p_lng, p_radius_m, 200) n
  join public.stores s on s.id = n.store_id
  join public.products p on p.store_id = s.id
  where public.store_open_now(s.accepts_orders, s.order_hours)
    and p.status = 'active'
    and not p.variants_enabled
    and p.sale_price_vnd is not null
    and p.sale_price_vnd < p.price_vnd
    and p.price_vnd > 0
    and (p.stock_quantity is null or p.stock_quantity > 0)
    and (p.sold_out_until is null or p.sold_out_until <= now())
  order by 1 - p.sale_price_vnd::numeric / p.price_vnd desc, n.distance_m
  limit least(greatest(coalesce(p_limit, 12), 1), 200);
$$;

revoke all on function public.store_open_now(boolean, jsonb) from public;
grant execute on function public.store_open_now(boolean, jsonb) to anon, authenticated;
revoke all on function public.get_nearby_stores(double precision, double precision, integer, integer) from public;
grant execute on function public.get_nearby_stores(double precision, double precision, integer, integer) to anon, authenticated;
revoke all on function public.get_nearby_deals(double precision, double precision, integer, integer) from public;
grant execute on function public.get_nearby_deals(double precision, double precision, integer, integer) to anon, authenticated;

commit;
-- Rollback: drop function public.get_nearby_deals(double precision, double precision, integer, integer);
-- drop function public.get_nearby_stores(double precision, double precision, integer, integer);
-- drop function public.store_open_now(boolean, jsonb);
