-- The app lists treat a store without a running service plan as closed, 2026-12-29.
--
-- Such a store cannot take orders (enforce_merchant_order_plan), and the website and the store page of the app
-- already say so. The lists only looked at the switch (accepts_orders) and the hours, and the switch keeps its
-- value when a plan ends, so a store whose plan expired still looked open in search, home and deals.
--
-- stores_without_plan(ids) answers for many stores with one query. Asking merchant_plan_allows_orders store by
-- store made the search 50% slower with 105 stores. The app calls it too, for the lists it builds itself.
--
-- Not changed: flash_list and get_public_store_promotions already require a current plan with 'promotions';
-- the stores stay listed (as closed), and the owner's saved switch is not touched.
--
-- The list functions are the live definitions with only the open check changed. No table is altered.
-- Rerunning: safe. Rollback: run the same functions from 202612280002 (get_nearby_deals: 202612150004), then
-- drop function public.stores_without_plan(uuid[]).

begin;

-- Which of these stores cannot take orders for lack of a plan: the rule of merchant_plan_allows_orders (202611160013),
-- keep them the same. Security definer because customers cannot read billing_owner_id or payments; they could already
-- ask merchant_plan_allows_orders about any store.
create or replace function public.stores_without_plan(p_store_ids uuid[])
returns table (store_id uuid) language sql stable security definer set search_path = '' as $$
  select s.id from public.stores s
  where s.id = any(p_store_ids) and s.billing_owner_id is not null
    and not exists (
      select 1 from public.merchant_plan_payments p
      where p.user_id = s.billing_owner_id and p.status = 'approved' and p.valid_until > now()
    );
$$;
revoke all on function public.stores_without_plan(uuid[]) from public;
grant execute on function public.stores_without_plan(uuid[]) to anon, authenticated;

create or replace function public.get_nearby_deals(p_lat double precision, p_lng double precision, p_radius_m integer DEFAULT 7000, p_limit integer DEFAULT 12)
 RETURNS TABLE(product_id uuid, store_id uuid, name text, image_url text, price_vnd bigint, sale_price_vnd bigint, distance_m double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select p.id, p.store_id, p.name::text, p.image_url::text, p.price_vnd::bigint,
         p.sale_price_vnd::bigint, n.distance_m
  from public.get_nearby_stores(p_lat, p_lng, p_radius_m, 200) n
  join public.stores s on s.id = n.store_id
  join public.products p on p.store_id = s.id
  where (public.store_open_now(s.accepts_orders, s.order_hours)
           and s.id not in (select w.store_id from public.stores_without_plan(array(select x.id from public.stores x where x.status = 'active' and x.show_in_app)) w))
    and p.status = 'active'
    and not p.variants_enabled
    and p.sale_price_vnd is not null
    and p.sale_price_vnd < p.price_vnd
    and p.price_vnd > 0
    and (p.stock_quantity is null or p.stock_quantity > 0)
    and (p.sold_out_until is null or p.sold_out_until <= now())
  order by 1 - p.sale_price_vnd::numeric / p.price_vnd desc, n.distance_m
  limit least(greatest(coalesce(p_limit, 12), 1), 200);
$function$;

create or replace function public.search_menu_ranked(p_term text)
 RETURNS TABLE(store_id uuid, product_id uuid, score integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with q as materialized (
   select public.menu_phrase(left(p_term,80)) term,public.menu_expansions(p_term) related
 ), shops as materialized (
   select s.id,public.menu_phrase(s.name) label,(public.store_open_now(s.accepts_orders, s.order_hours)
           and s.id not in (select w.store_id from public.stores_without_plan(array(select x.id from public.stores x where x.status = 'active' and x.show_in_app)) w)) opened
   from public.stores s where s.status='active' and s.show_in_app
 ), ranked as materialized (
   select s.id sid,null::uuid pid,public.menu_match_score(q.term,s.label) points,s.opened
   from shops s cross join q where q.term<>''
   union all
   select s.id,p.id,greatest(public.menu_match_score(q.term,public.menu_phrase(p.name),s.label),
     case when q.related is not null and exists(
       select 1 from unnest(q.related) phrase
       where strpos(' '||public.menu_phrase(p.name)||' ',' '||phrase||' ')>0
     ) then 60 else 0 end),s.opened
   from shops s join public.products p on p.store_id=s.id cross join q
   where q.term<>'' and p.status='active' and (p.sold_out_until is null or p.sold_out_until<=now())
     and (p.stock_quantity is null or p.stock_quantity>0)
 ), hits as (
   (select * from ranked where pid is null and points>0 order by opened desc,points desc,sid limit 50)
   union all
   (select * from ranked where pid is not null and points>0 order by opened desc,points desc,pid limit 100)
 )
 select sid,pid,points from hits order by opened desc,points desc,sid,pid;
$function$;

-- The open check moves into the store step (materialized), so it runs once per store and not once per dish.
create or replace function public.homepage_product_candidates(p_ctx jsonb, p_radius_m integer, p_open_only boolean)
 RETURNS TABLE(product_id uuid, store_id uuid, name text, image_url text, price_vnd bigint, sale_price_vnd bigint, variant_price_vnd bigint, has_variants boolean, created_at timestamp with time zone, distance_m double precision, store_open boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with pt as (
    select (p_ctx ->> 'lat')::double precision as lat, (p_ctx ->> 'lng')::double precision as lng
  ),
  st as materialized (
    select s.id, (public.store_open_now(s.accepts_orders, s.order_hours)
           and s.id not in (select w.store_id from public.stores_without_plan(array(select x.id from public.stores x where x.status = 'active' and x.show_in_app)) w)) as opened,
           case when pt.lat is null then null
                else public.distance_m(pt.lat, pt.lng, s.latitude, s.longitude) end as d
    from public.stores s, pt
    where s.status = 'active' and s.show_in_app
      and (pt.lat is null or (s.latitude is not null and s.longitude is not null
           and s.latitude between pt.lat - p_radius_m / 111000.0 and pt.lat + p_radius_m / 111000.0))
  )
  select p.id, p.store_id, p.name::text, p.image_url::text, p.price_vnd::bigint,
         case when not p.variants_enabled and p.sale_price_vnd is not null
                   and p.sale_price_vnd < p.price_vnd then p.sale_price_vnd::bigint end,
         v.min_price::bigint, p.variants_enabled, p.created_at, st.d,
         st.opened
  from st
  join public.products p on p.store_id = st.id
  left join lateral (
    select min(x.price_vnd) as min_price, count(*) as n
    from public.product_variant_drafts x
    where x.product_id = p.id and x.store_id = p.store_id
      and (x.stock_quantity is null or x.stock_quantity > 0)
  ) v on p.variants_enabled
  where (st.d is null or st.d <= p_radius_m)
    and p.status = 'active'
    and (p.stock_quantity is null or p.stock_quantity > 0)
    and (p.sold_out_until is null or p.sold_out_until <= now())
    and (not p.variants_enabled or v.n > 0)
    and (not coalesce(p_open_only, true) or st.opened);
$function$;

create or replace function public.homepage_store_candidates(p_ctx jsonb, p_radius_m integer)
 RETURNS TABLE(store_id uuid, distance_m double precision, store_open boolean, delivers boolean, created_at timestamp with time zone, orders_30d integer, rating_avg numeric, rating_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with pt as (
    select (p_ctx ->> 'lat')::double precision as lat, (p_ctx ->> 'lng')::double precision as lng
  ),
  st as (
    select s.*, case when pt.lat is null or s.latitude is null then null
                     else public.distance_m(pt.lat, pt.lng, s.latitude, s.longitude) end as d
    from public.stores s, pt
    where s.status = 'active' and s.show_in_app
      and (pt.lat is null or (s.latitude is not null and s.longitude is not null
           and s.latitude between pt.lat - p_radius_m / 111000.0 and pt.lat + p_radius_m / 111000.0))
  )
  select st.id, st.d, (public.store_open_now(st.accepts_orders, st.order_hours)
           and st.id not in (select w.store_id from public.stores_without_plan(array(select x.id from public.stores x where x.status = 'active' and x.show_in_app)) w)),
         case when st.d is null then null else st.delivery_enabled and st.d <= st.delivery_radius_m end,
         st.created_at, coalesce(ss.orders_30d, 0), coalesce(ss.rating_avg, 0),
         coalesce(ss.rating_count, 0)
  from st left join public.store_statistics ss on ss.store_id = st.id
  where st.d is null or st.d <= p_radius_m;
$function$;

create or replace function public.homepage_products_by_ids(p_ids uuid[], p_ctx jsonb)
 RETURNS TABLE(product_id uuid, store_id uuid, name text, image_url text, price_vnd bigint, sale_price_vnd bigint, variant_price_vnd bigint, has_variants boolean, distance_m double precision, available boolean, ord integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id, p.store_id, p.name::text, p.image_url::text, p.price_vnd::bigint,
         case when not p.variants_enabled and p.sale_price_vnd is not null
                   and p.sale_price_vnd < p.price_vnd then p.sale_price_vnd::bigint end,
         v.min_price::bigint, p.variants_enabled,
         case when p_ctx ->> 'lat' is null or s.latitude is null then null
              else public.distance_m((p_ctx ->> 'lat')::double precision,
                                     (p_ctx ->> 'lng')::double precision, s.latitude, s.longitude) end,
         p.status = 'active'
           and (p.stock_quantity is null or p.stock_quantity > 0)
           and (p.sold_out_until is null or p.sold_out_until <= now())
           and (not p.variants_enabled or coalesce(v.n, 0) > 0)
           and (public.store_open_now(s.accepts_orders, s.order_hours)
           and s.id not in (select w.store_id from public.stores_without_plan(array(select x.store_id from public.products x where x.id = any(p_ids))) w)),
         ids.ord::integer
  from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as ids(id, ord)
  join public.products p on p.id = ids.id and p.status in ('active', 'archived')
  join public.stores s on s.id = p.store_id and s.status in ('active', 'paused') and s.show_in_app
  left join lateral (
    select min(x.price_vnd) as min_price, count(*) as n
    from public.product_variant_drafts x
    where x.product_id = p.id and x.store_id = p.store_id
      and (x.stock_quantity is null or x.stock_quantity > 0)
  ) v on p.variants_enabled
  order by ids.ord;
$function$;

create or replace function public.homepage_stores_by_ids(p_ids uuid[], p_ctx jsonb, p_extra jsonb[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_agg(public.homepage_store_json(s.id, d.d,
           s.status = 'active' and (public.store_open_now(s.accepts_orders, s.order_hours)
           and s.id not in (select w.store_id from public.stores_without_plan(p_ids) w)),
           case when d.d is null then null else s.delivery_enabled and d.d <= s.delivery_radius_m end,
           coalesce(p_extra[ids.ord], '{}'::jsonb)) order by ids.ord)
  from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as ids(id, ord)
  join public.stores s on s.id = ids.id and s.status in ('active', 'paused') and s.show_in_app
  cross join lateral (select case when p_ctx ->> 'lat' is null or s.latitude is null then null
      else public.distance_m((p_ctx ->> 'lat')::double precision, (p_ctx ->> 'lng')::double precision,
                             s.latitude, s.longitude) end as d) d;
$function$;

commit;

notify pgrst, 'reload schema';
