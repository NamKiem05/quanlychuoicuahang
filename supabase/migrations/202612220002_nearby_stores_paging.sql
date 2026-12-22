-- Nearby stores one page at a time.
--
-- get_nearby_stores (202612150004) returns at most 200 stores, nearest first, with no way to ask
-- for the ones after them: where more than that many stores are within the radius, the farther
-- ones never reach the app. get_nearby_stores_page takes an offset so the app can load the next
-- page as the customer scrolls. Same rules as get_nearby_stores (active stores with a location,
-- straight-line distance, same radius bounds); pages are ordered by distance, then id, so two
-- equally far stores never land on two pages or on none.
--
-- get_nearby_stores stays for app versions that already call it.

create function public.get_nearby_stores_page(
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 10000,
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (store_id uuid, distance_m double precision)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select least(greatest(coalesce(p_radius_m, 10000), 100), 50000)::double precision as radius,
           least(greatest(coalesce(p_limit, 30), 1), 100) as cap,
           least(greatest(coalesce(p_offset, 0), 0), 100000) as skip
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
  order by near.d, near.id
  limit (select cap from q)
  offset (select skip from q);
$$;

revoke all on function public.get_nearby_stores_page(double precision, double precision, integer, integer, integer) from public;
grant execute on function public.get_nearby_stores_page(double precision, double precision, integer, integer, integer) to anon, authenticated;

-- Rollback:
-- drop function public.get_nearby_stores_page(double precision, double precision, integer, integer, integer);
