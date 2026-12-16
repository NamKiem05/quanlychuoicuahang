-- Dynamic homepage for the customer app (GrowDesk Mobile): the server decides which sections the
-- home page shows, in which order, with which items, from configuration, the customer's place,
-- the time of day and (when signed in) the customer's own history. Rule-based ranking, no ML.
--
-- Configuration (managed by platform admins with content.manage; the admin page comes later):
-- * homepage_sections: one row per section (code, titles, section_type = which resolver fills it,
--   data_source, layout_type from a fixed list, colours, order, item limit, schedule, provinces,
--   audience, settings). Draft rows are ignored until published.
-- * homepage_section_items: hand-picked products or stores, banners and platform categories.
-- * recommendation_settings: one row with the ranking weights (they must add up to 1) and limits.
--
-- Statistics (rebuilt every 15 minutes by pg_cron, never while a customer opens the page):
-- * product_statistics / store_statistics: units sold in 24 h / 7 d / 30 d (paid or completed,
--   not cancelled or rejected, not fully refunded), distinct viewers in 30 days, favourites and
--   published review ratings. Not readable by clients; only the functions below use them.
--
-- Customer data (each customer sees and changes only their own rows; user ids always come from
-- auth.uid(), never from the request):
-- * customer_product_favorites / customer_store_favorites: favourites, synced to the account.
-- * customer_store_views: the last time the customer opened each store ("Quán đã xem").
-- * customer_interactions: behaviour events from the app (views, clicks, searches, add to cart),
--   rate limited and de-duplicated, kept 90 days. Checkout and completed orders are recorded by a
--   trigger on orders, never taken from the app.
--
-- Functions for the app:
-- * get_mobile_homepage(lat, lng, province): the sections to show, with their items, already
--   filtered (active stores and products, in stock, open stores, schedule, province, audience,
--   login). A section that fails is skipped; it never breaks the page.
-- * get_mobile_homepage_section(code, lat, lng, province, offset, limit): one section with paging,
--   for "Xem tất cả".
-- * set_customer_favorite(kind, id, on), sync_customer_local(store ids, recent views),
--   track_customer_events(events).
--
-- Each section_type has a resolver function public.homepage_items_<section_type>(section, ctx,
-- offset, limit, exclude) returning {"items": [...]} (optionally "title"/"subtitle"). A new type
-- needs its function and a value in the section_type check; get_mobile_homepage does not change.
begin;

-- ---------------------------------------------------------------------------------------------
-- Configuration
-- ---------------------------------------------------------------------------------------------

create table public.homepage_sections (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z][a-z0-9_]{1,59}$'),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  subtitle text not null default '' check (char_length(subtitle) <= 160),
  description text not null default '' check (char_length(description) <= 500),
  section_type text not null check (section_type in (
    'banners', 'categories', 'featured_products', 'favorite_products', 'favorite_stores',
    'recent_stores', 'nearby_stores', 'popular_stores', 'best_selling_products',
    'discounted_products', 'for_you', 'new_stores', 'reorder', 'time_based', 'vouchers',
    'all_stores'
  )),
  data_source text not null check (data_source in (
    'manual', 'automatic', 'personalized', 'location_based', 'time_based', 'hybrid'
  )),
  layout_type text not null check (layout_type in (
    'horizontal_scroll', 'vertical_list', 'grid_2_columns', 'grid_3_columns', 'banner_slider',
    'category_grid', 'featured_card', 'store_list', 'product_list'
  )),
  icon text check (icon is null or icon ~ '^[a-z0-9-]{1,40}$'),
  background_color text check (background_color is null or background_color ~ '^#[0-9A-Fa-f]{6}$'),
  text_color text check (text_color is null or text_color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0,
  item_limit integer not null default 10 check (item_limit between 1 and 100),
  minimum_items integer not null default 1 check (minimum_items between 0 and 100),
  is_active boolean not null default true,
  status text not null default 'published' check (status in ('draft', 'published')),
  hide_if_empty boolean not null default true,
  requires_login boolean not null default false,
  show_view_all boolean not null default false,
  start_at timestamptz,
  end_at timestamptz,
  province_codes smallint[],
  audience text not null default 'all'
    check (audience in ('all', 'guest', 'signed_in', 'new_customer', 'returning')),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (end_at is null or start_at is null or end_at > start_at)
);
create index homepage_sections_live_idx on public.homepage_sections (sort_order)
  where is_active and status = 'published';

create table public.homepage_section_items (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.homepage_sections (id) on delete cascade,
  item_type text not null check (item_type in ('product', 'store', 'banner', 'category')),
  product_id uuid references public.products (id) on delete cascade,
  store_id uuid references public.stores (id) on delete cascade,
  title text check (title is null or char_length(btrim(title)) between 1 and 80),
  subtitle text check (subtitle is null or char_length(subtitle) <= 160),
  tag text check (tag is null or char_length(tag) <= 30),
  image_url text check (image_url is null or image_url ~ '^https://'),
  icon text check (icon is null or icon ~ '^[a-z0-9-]{1,40}$'),
  tint text check (tint is null or tint ~ '^#[0-9A-Fa-f]{6}$'),
  soft text check (soft is null or soft ~ '^#[0-9A-Fa-f]{6}$'),
  target_type text check (target_type in ('store', 'product', 'category', 'promotion', 'url', 'search')),
  target_value text check (target_value is null or char_length(target_value) <= 500),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  start_at timestamptz,
  end_at timestamptz,
  province_codes smallint[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((item_type = 'product') = (product_id is not null)),
  check (item_type <> 'store' or store_id is not null),
  check (item_type not in ('banner', 'category') or title is not null),
  check (target_type is distinct from 'url' or target_value ~ '^https://'),
  check (end_at is null or start_at is null or end_at > start_at)
);
create index homepage_section_items_section_idx
  on public.homepage_section_items (section_id, sort_order);
create unique index homepage_section_items_product_uidx
  on public.homepage_section_items (section_id, product_id) where product_id is not null;
create unique index homepage_section_items_store_uidx
  on public.homepage_section_items (section_id, store_id) where item_type = 'store';

create table public.recommendation_settings (
  id boolean primary key default true check (id),
  sales_weight numeric(4, 3) not null default 0.35 check (sales_weight between 0 and 1),
  rating_weight numeric(4, 3) not null default 0.20 check (rating_weight between 0 and 1),
  view_weight numeric(4, 3) not null default 0.15 check (view_weight between 0 and 1),
  distance_weight numeric(4, 3) not null default 0.15 check (distance_weight between 0 and 1),
  favorite_weight numeric(4, 3) not null default 0.10 check (favorite_weight between 0 and 1),
  promotion_weight numeric(4, 3) not null default 0.05 check (promotion_weight between 0 and 1),
  per_store_cap integer not null default 2 check (per_store_cap between 1 and 10),
  default_radius_m integer not null default 10000 check (default_radius_m between 500 and 50000),
  new_store_days integer not null default 30 check (new_store_days between 1 and 365),
  recent_store_limit integer not null default 20 check (recent_store_limit between 1 and 50),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (sales_weight + rating_weight + view_weight + distance_weight + favorite_weight
         + promotion_weight = 1)
);
insert into public.recommendation_settings (id) values (true);

-- Platform admins with content.manage edit the configuration (the web admin page will use this);
-- nobody else reads it directly: the app gets the resolved page from get_mobile_homepage.
alter table public.homepage_sections enable row level security;
alter table public.homepage_section_items enable row level security;
alter table public.recommendation_settings enable row level security;
create policy homepage_sections_admin on public.homepage_sections for all to authenticated
  using ((select public.has_platform_permission('content.manage')))
  with check ((select public.has_platform_permission('content.manage')));
create policy homepage_section_items_admin on public.homepage_section_items for all to authenticated
  using ((select public.has_platform_permission('content.manage')))
  with check ((select public.has_platform_permission('content.manage')));
create policy recommendation_settings_admin on public.recommendation_settings for all to authenticated
  using ((select public.has_platform_permission('content.manage')))
  with check ((select public.has_platform_permission('content.manage')));
revoke all on public.homepage_sections, public.homepage_section_items,
  public.recommendation_settings from anon, authenticated;
grant select, insert, update, delete on public.homepage_sections, public.homepage_section_items
  to authenticated;
grant select, update on public.recommendation_settings to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Customer data
-- ---------------------------------------------------------------------------------------------

create table public.customer_product_favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index customer_product_favorites_product_idx on public.customer_product_favorites (product_id);

create table public.customer_store_favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
create index customer_store_favorites_store_idx on public.customer_store_favorites (store_id);

create table public.customer_store_views (
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
create index customer_store_views_recent_idx on public.customer_store_views (user_id, viewed_at desc);

create table public.customer_interactions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  event_type text not null check (event_type in (
    'homepage_view', 'section_impression', 'section_click', 'product_view', 'store_view',
    'product_click', 'store_click', 'product_favorite', 'product_unfavorite', 'store_favorite',
    'store_unfavorite', 'search', 'add_to_cart', 'checkout', 'order_completed'
  )),
  product_id uuid references public.products (id) on delete set null,
  store_id uuid references public.stores (id) on delete set null,
  section_code text check (section_code is null or section_code ~ '^[a-z][a-z0-9_]{1,59}$'),
  position smallint check (position is null or position between 0 and 500),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 1024),
  created_at timestamptz not null default now()
);
create index customer_interactions_user_idx on public.customer_interactions (user_id, created_at desc);
create index customer_interactions_type_idx on public.customer_interactions (event_type, created_at);
create index customer_interactions_product_idx on public.customer_interactions (product_id, created_at)
  where product_id is not null;

alter table public.customer_product_favorites enable row level security;
alter table public.customer_store_favorites enable row level security;
alter table public.customer_store_views enable row level security;
alter table public.customer_interactions enable row level security;
create policy customer_product_favorites_own on public.customer_product_favorites
  for select to authenticated using (user_id = (select auth.uid()));
create policy customer_product_favorites_delete_own on public.customer_product_favorites
  for delete to authenticated using (user_id = (select auth.uid()));
create policy customer_store_favorites_own on public.customer_store_favorites
  for select to authenticated using (user_id = (select auth.uid()));
create policy customer_store_favorites_delete_own on public.customer_store_favorites
  for delete to authenticated using (user_id = (select auth.uid()));
create policy customer_store_views_own on public.customer_store_views
  for select to authenticated using (user_id = (select auth.uid()));
create policy customer_store_views_delete_own on public.customer_store_views
  for delete to authenticated using (user_id = (select auth.uid()));
create policy customer_interactions_own on public.customer_interactions
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.customer_product_favorites, public.customer_store_favorites,
  public.customer_store_views, public.customer_interactions from anon, authenticated;
-- Reads and deletes go through RLS; writes only through the functions below (limits, checks).
grant select, delete on public.customer_product_favorites, public.customer_store_favorites,
  public.customer_store_views to authenticated;
grant select on public.customer_interactions to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Statistics
-- ---------------------------------------------------------------------------------------------

create table public.product_statistics (
  product_id uuid primary key references public.products (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  sold_24h integer not null default 0,
  sold_7d integer not null default 0,
  sold_30d integer not null default 0,
  views_30d integer not null default 0,
  favorites integer not null default 0,
  rating_avg numeric(3, 2) not null default 0,
  rating_count integer not null default 0,
  refreshed_at timestamptz not null default now()
);
create index product_statistics_store_idx on public.product_statistics (store_id);

create table public.store_statistics (
  store_id uuid primary key references public.stores (id) on delete cascade,
  orders_30d integer not null default 0,
  views_30d integer not null default 0,
  favorites integer not null default 0,
  rating_avg numeric(3, 2) not null default 0,
  rating_count integer not null default 0,
  refreshed_at timestamptz not null default now()
);

alter table public.product_statistics enable row level security;
alter table public.store_statistics enable row level security;
revoke all on public.product_statistics, public.store_statistics from anon, authenticated;

-- An order that counts as sold: paid or completed, not cancelled or rejected, not fully refunded.
-- A partial refund cannot be traced to dishes, so the order still counts.
create function public.homepage_order_sold(
  p_status public.order_status, p_payment text, p_total bigint, p_refund bigint,
  p_refunded_at timestamptz
) returns boolean language sql immutable parallel safe set search_path = '' as $$
  select (p_payment = 'paid' or p_status = 'completed')
    and p_status not in ('cancelled', 'rejected')
    and not (p_refunded_at is not null and coalesce(p_refund, 0) >= p_total);
$$;

create function public.refresh_homepage_statistics()
returns void language plpgsql security definer set search_path = '' as $$
begin
  with sold as (
    select i.product_id,
           sum(i.quantity) filter (where o.created_at >= now() - interval '24 hours') as s24,
           sum(i.quantity) filter (where o.created_at >= now() - interval '7 days') as s7,
           sum(i.quantity) as s30
    from public.orders o
    join public.order_items i on i.order_id = o.id and i.store_id = o.store_id
    where o.created_at >= now() - interval '30 days'
      and i.product_id is not null
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at)
    group by i.product_id
  ),
  viewed as (
    select product_id, count(distinct user_id) as n
    from public.customer_interactions
    where event_type = 'product_view' and product_id is not null
      and created_at >= now() - interval '30 days'
    group by product_id
  ),
  liked as (
    select product_id, count(*) as n from public.customer_product_favorites group by product_id
  ),
  rated as (
    select product_id, avg(rating) as avg, count(*) as n
    from public.reviews where status = 'published' and product_id is not null
    group by product_id
  )
  insert into public.product_statistics as ps (product_id, store_id, sold_24h, sold_7d, sold_30d,
    views_30d, favorites, rating_avg, rating_count, refreshed_at)
  select p.id, p.store_id, coalesce(sold.s24, 0), coalesce(sold.s7, 0), coalesce(sold.s30, 0),
         coalesce(viewed.n, 0), coalesce(liked.n, 0), round(coalesce(rated.avg, 0), 2),
         coalesce(rated.n, 0), now()
  from public.products p
  left join sold on sold.product_id = p.id
  left join viewed on viewed.product_id = p.id
  left join liked on liked.product_id = p.id
  left join rated on rated.product_id = p.id
  where p.status = 'active'
  on conflict (product_id) do update set
    store_id = excluded.store_id, sold_24h = excluded.sold_24h, sold_7d = excluded.sold_7d,
    sold_30d = excluded.sold_30d, views_30d = excluded.views_30d, favorites = excluded.favorites,
    rating_avg = excluded.rating_avg, rating_count = excluded.rating_count,
    refreshed_at = excluded.refreshed_at;
  delete from public.product_statistics ps
  where not exists (select 1 from public.products p where p.id = ps.product_id and p.status = 'active');

  with orders30 as (
    select o.store_id, count(*) as n from public.orders o
    where o.created_at >= now() - interval '30 days'
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at)
    group by o.store_id
  ),
  viewed as (
    select store_id, count(distinct user_id) as n from public.customer_interactions
    where event_type = 'store_view' and store_id is not null
      and created_at >= now() - interval '30 days'
    group by store_id
  ),
  liked as (select store_id, count(*) as n from public.customer_store_favorites group by store_id),
  rated as (
    select store_id, avg(rating) as avg, count(*) as n from public.reviews
    where status = 'published' group by store_id
  )
  insert into public.store_statistics as ss (store_id, orders_30d, views_30d, favorites,
    rating_avg, rating_count, refreshed_at)
  select s.id, coalesce(orders30.n, 0), coalesce(viewed.n, 0), coalesce(liked.n, 0),
         round(coalesce(rated.avg, 0), 2), coalesce(rated.n, 0), now()
  from public.stores s
  left join orders30 on orders30.store_id = s.id
  left join viewed on viewed.store_id = s.id
  left join liked on liked.store_id = s.id
  left join rated on rated.store_id = s.id
  where s.status = 'active'
  on conflict (store_id) do update set
    orders_30d = excluded.orders_30d, views_30d = excluded.views_30d,
    favorites = excluded.favorites, rating_avg = excluded.rating_avg,
    rating_count = excluded.rating_count, refreshed_at = excluded.refreshed_at;
  delete from public.store_statistics ss
  where not exists (select 1 from public.stores s where s.id = ss.store_id and s.status = 'active');
end;
$$;
revoke all on function public.refresh_homepage_statistics() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Ranking
-- ---------------------------------------------------------------------------------------------

-- Weights of a section (settings.weights) when valid (six numbers in [0, 1] adding up to 1),
-- else the platform defaults.
create function public.homepage_weights(p_settings jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  w jsonb := p_settings -> 'weights';
  k text;
  total numeric := 0;
  r public.recommendation_settings%rowtype;
begin
  if jsonb_typeof(w) = 'object' then
    begin
      foreach k in array array['sales', 'rating', 'view', 'distance', 'favorite', 'promotion'] loop
        if jsonb_typeof(w -> k) <> 'number' or (w ->> k)::numeric < 0 or (w ->> k)::numeric > 1 then
          raise exception 'bad weight';
        end if;
        total := total + (w ->> k)::numeric;
      end loop;
      if abs(total - 1) < 0.0005 then return w; end if;
    exception when others then null;
    end;
  end if;
  select * into r from public.recommendation_settings where id;
  return jsonb_build_object('sales', r.sales_weight, 'rating', r.rating_weight,
    'view', r.view_weight, 'distance', r.distance_weight, 'favorite', r.favorite_weight,
    'promotion', r.promotion_weight);
end;
$$;

-- The ranking score of one product, every part on a 0..1 scale before weighting:
-- sales, views and favourites as log(1 + n) / log(1 + the largest n among the candidates);
-- rating as a Bayesian average (pulled towards 4 stars with 5 virtual reviews) / 5;
-- distance as 1 - distance / radius (0.5 without a place); promotion as min(discount / 50 %, 1).
-- A product younger than 14 days without sales gets +0.05 so it can be discovered.
create function public.homepage_product_score(
  p_sold integer, p_max_sold integer, p_rating numeric, p_rating_count integer,
  p_views integer, p_max_views integer, p_distance_m double precision, p_radius_m integer,
  p_favorites integer, p_max_favorites integer, p_discount numeric, p_is_new boolean,
  p_weights jsonb
) returns numeric language sql immutable parallel safe set search_path = '' as $$
  select round((
      (p_weights ->> 'sales')::numeric
        * coalesce(ln(1 + greatest(p_sold, 0)) / nullif(ln(1 + greatest(p_max_sold, 0)), 0), 0)
    + (p_weights ->> 'rating')::numeric
        * ((coalesce(p_rating, 0) * greatest(p_rating_count, 0) + 4.0 * 5)
           / (greatest(p_rating_count, 0) + 5)) / 5
    + (p_weights ->> 'view')::numeric
        * coalesce(ln(1 + greatest(p_views, 0)) / nullif(ln(1 + greatest(p_max_views, 0)), 0), 0)
    + (p_weights ->> 'distance')::numeric
        * case when p_distance_m is null or coalesce(p_radius_m, 0) <= 0 then 0.5
               else greatest(0, 1 - p_distance_m / p_radius_m)::numeric end
    + (p_weights ->> 'favorite')::numeric
        * coalesce(ln(1 + greatest(p_favorites, 0)) / nullif(ln(1 + greatest(p_max_favorites, 0)), 0), 0)
    + (p_weights ->> 'promotion')::numeric * least(greatest(coalesce(p_discount, 0), 0) / 0.5, 1)
    + case when p_is_new and coalesce(p_sold, 0) = 0 then 0.05 else 0 end
  )::numeric, 4);
$$;

-- Products that can be ordered now: active product in an active store (within the radius when
-- there is a place), in stock (variants: at least one in stock), open store unless p_open_only is
-- false. Sale price only for products without variants, as on the web.
create function public.homepage_product_candidates(p_ctx jsonb, p_radius_m integer, p_open_only boolean)
returns table (
  product_id uuid, store_id uuid, name text, image_url text, price_vnd bigint,
  sale_price_vnd bigint, variant_price_vnd bigint, has_variants boolean,
  created_at timestamptz, distance_m double precision, store_open boolean
)
language sql stable security definer set search_path = '' as $$
  with pt as (
    select (p_ctx ->> 'lat')::double precision as lat, (p_ctx ->> 'lng')::double precision as lng
  ),
  st as (
    select s.id, s.accepts_orders, s.order_hours,
           case when pt.lat is null then null
                else public.distance_m(pt.lat, pt.lng, s.latitude, s.longitude) end as d
    from public.stores s, pt
    where s.status = 'active'
      and (pt.lat is null or (s.latitude is not null and s.longitude is not null
           and s.latitude between pt.lat - p_radius_m / 111000.0 and pt.lat + p_radius_m / 111000.0))
  )
  select p.id, p.store_id, p.name::text, p.image_url::text, p.price_vnd::bigint,
         case when not p.variants_enabled and p.sale_price_vnd is not null
                   and p.sale_price_vnd < p.price_vnd then p.sale_price_vnd::bigint end,
         v.min_price::bigint, p.variants_enabled, p.created_at, st.d,
         public.store_open_now(st.accepts_orders, st.order_hours)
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
    and (not coalesce(p_open_only, true) or public.store_open_now(st.accepts_orders, st.order_hours));
$$;

-- Candidates with their statistics and score, at most p_cap per store, best first.
create function public.homepage_ranked_products(
  p_ctx jsonb, p_weights jsonb, p_radius_m integer, p_exclude uuid[], p_cap integer
)
returns table (
  product_id uuid, store_id uuid, name text, image_url text, price_vnd bigint,
  sale_price_vnd bigint, variant_price_vnd bigint, has_variants boolean,
  distance_m double precision, sold_24h integer, sold_7d integer, sold_30d integer,
  discount numeric, score numeric
)
language sql stable security definer set search_path = '' as $$
  with c as (
    select c.*,
           coalesce(ps.sold_24h, 0) as s24, coalesce(ps.sold_7d, 0) as s7,
           coalesce(ps.sold_30d, 0) as s30, coalesce(ps.views_30d, 0) as vw,
           coalesce(ps.favorites, 0) as fv, coalesce(ps.rating_avg, 0) as ra,
           coalesce(ps.rating_count, 0) as rc,
           case when c.sale_price_vnd is not null and c.price_vnd > 0
                then (c.price_vnd - c.sale_price_vnd)::numeric / c.price_vnd else 0 end as disc
    from public.homepage_product_candidates(p_ctx, p_radius_m, true) c
    left join public.product_statistics ps on ps.product_id = c.product_id
    where not (c.product_id = any (coalesce(p_exclude, '{}'::uuid[])))
  ),
  scored as (
    select c.*, public.homepage_product_score(
             c.s30, max(c.s30) over (), c.ra, c.rc, c.vw, max(c.vw) over (), c.distance_m,
             p_radius_m, c.fv, max(c.fv) over (), c.disc,
             c.created_at > now() - interval '14 days', p_weights) as sc
    from c
  ),
  capped as (
    select scored.*, row_number() over (partition by scored.store_id
                                         order by scored.sc desc, scored.product_id) as rn
    from scored
  )
  select capped.product_id, capped.store_id, capped.name, capped.image_url, capped.price_vnd,
         capped.sale_price_vnd, capped.variant_price_vnd, capped.has_variants, capped.distance_m,
         capped.s24, capped.s7, capped.s30, capped.disc, capped.sc
  from capped
  where capped.rn <= greatest(coalesce(p_cap, 2), 1)
  order by capped.sc desc, capped.product_id;
$$;

-- The JSON of one product item (prices are today's prices, never order snapshots).
create function public.homepage_product_json(
  p_product_id uuid, p_store_id uuid, p_name text, p_image text, p_price bigint, p_sale bigint,
  p_variant_price bigint, p_has_variants boolean, p_distance double precision, p_available boolean,
  p_extra jsonb default '{}'::jsonb
) returns jsonb language sql immutable parallel safe set search_path = '' as $$
  select jsonb_build_object(
    'product_id', p_product_id, 'store_id', p_store_id, 'name', p_name, 'image_url', p_image,
    'price_vnd', p_price, 'sale_price_vnd', p_sale, 'variant_price_vnd', p_variant_price,
    'has_variants', p_has_variants,
    'distance_m', case when p_distance is null then null else round(p_distance::numeric) end,
    'available', p_available,
    'discount_percent', case when p_sale is not null and p_price > 0
                             then round((p_price - p_sale) * 100.0 / p_price) else 0 end
  ) || coalesce(p_extra, '{}'::jsonb);
$$;

-- Any products by id, available or not (favourites, reorder, hand-picked), in id order given.
create function public.homepage_products_by_ids(p_ids uuid[], p_ctx jsonb)
returns table (
  product_id uuid, store_id uuid, name text, image_url text, price_vnd bigint,
  sale_price_vnd bigint, variant_price_vnd bigint, has_variants boolean,
  distance_m double precision, available boolean, ord integer
)
language sql stable security definer set search_path = '' as $$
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
           and public.store_open_now(s.accepts_orders, s.order_hours),
         ids.ord::integer
  from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as ids(id, ord)
  join public.products p on p.id = ids.id and p.status in ('active', 'archived')
  join public.stores s on s.id = p.store_id and s.status in ('active', 'paused')
  left join lateral (
    select min(x.price_vnd) as min_price, count(*) as n
    from public.product_variant_drafts x
    where x.product_id = p.id and x.store_id = p.store_id
      and (x.stock_quantity is null or x.stock_quantity > 0)
  ) v on p.variants_enabled
  order by ids.ord;
$$;

-- Active stores with their distance (within the radius when there is a place), open flag and
-- whether the store delivers to the place (null without a place).
create function public.homepage_store_candidates(p_ctx jsonb, p_radius_m integer)
returns table (
  store_id uuid, distance_m double precision, store_open boolean, delivers boolean,
  created_at timestamptz, orders_30d integer, rating_avg numeric, rating_count integer
)
language sql stable security definer set search_path = '' as $$
  with pt as (
    select (p_ctx ->> 'lat')::double precision as lat, (p_ctx ->> 'lng')::double precision as lng
  ),
  st as (
    select s.*, case when pt.lat is null or s.latitude is null then null
                     else public.distance_m(pt.lat, pt.lng, s.latitude, s.longitude) end as d
    from public.stores s, pt
    where s.status = 'active'
      and (pt.lat is null or (s.latitude is not null and s.longitude is not null
           and s.latitude between pt.lat - p_radius_m / 111000.0 and pt.lat + p_radius_m / 111000.0))
  )
  select st.id, st.d, public.store_open_now(st.accepts_orders, st.order_hours),
         case when st.d is null then null else st.delivery_enabled and st.d <= st.delivery_radius_m end,
         st.created_at, coalesce(ss.orders_30d, 0), coalesce(ss.rating_avg, 0),
         coalesce(ss.rating_count, 0)
  from st left join public.store_statistics ss on ss.store_id = st.id
  where st.d is null or st.d <= p_radius_m;
$$;

create function public.homepage_store_json(
  p_store_id uuid, p_distance double precision, p_open boolean, p_delivers boolean,
  p_extra jsonb default '{}'::jsonb
) returns jsonb language sql immutable parallel safe set search_path = '' as $$
  select jsonb_build_object(
    'store_id', p_store_id,
    'distance_m', case when p_distance is null then null else round(p_distance::numeric) end,
    'open', p_open, 'delivers', p_delivers
  ) || coalesce(p_extra, '{}'::jsonb);
$$;

-- Section radius: settings.radius_m (500 m .. 50 km) or the platform default.
create function public.homepage_radius(p_section public.homepage_sections, p_ctx jsonb)
returns integer language sql stable set search_path = '' as $$
  select least(greatest(coalesce(
    case when jsonb_typeof(p_section.settings -> 'radius_m') = 'number'
         then (p_section.settings ->> 'radius_m')::numeric::integer end,
    (p_ctx ->> 'radius_m')::integer, 10000), 500), 50000);
$$;

-- Wraps a sorted list of items fetched with one extra row into {"items", "has_more"}.
create function public.homepage_page(p_items jsonb, p_limit integer)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(coalesce(p_items, '[]'))
                         with ordinality as t(e, o) where o <= p_limit), '[]'::jsonb),
    'has_more', jsonb_array_length(coalesce(p_items, '[]')) > p_limit);
$$;

-- Hand-picked items of a section that are live now (schedule, province).
create function public.homepage_live_items(p_section_id uuid, p_ctx jsonb)
returns setof public.homepage_section_items
language sql stable security definer set search_path = '' as $$
  select i.* from public.homepage_section_items i
  where i.section_id = p_section_id and i.is_active
    and (i.start_at is null or i.start_at <= now())
    and (i.end_at is null or i.end_at > now())
    and (i.province_codes is null or (p_ctx ->> 'province')::smallint = any (i.province_codes))
  order by i.sort_order, i.created_at;
$$;

-- ---------------------------------------------------------------------------------------------
-- Resolvers: public.homepage_items_<section_type>(section, ctx, offset, limit, exclude)
-- ---------------------------------------------------------------------------------------------

create function public.homepage_items_banners(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare items jsonb;
begin
  select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'subtitle', i.subtitle,
           'tag', i.tag, 'image_url', i.image_url, 'target_type', i.target_type,
           'target_value', i.target_value, 'store_id', i.store_id))
    into items
  from (select * from public.homepage_live_items(p_section.id, p_ctx) l
        where l.item_type = 'banner' and l.image_url is not null
        offset p_offset limit p_limit + 1) i;
  -- No campaign banners: the cover photos of stores around the customer (open ones first).
  if items is null and coalesce(p_section.settings ->> 'fallback', '') = 'store_banners' then
    select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.name, 'subtitle', null,
             'tag', null, 'image_url', b.banner_url, 'target_type', 'store',
             'target_value', b.slug, 'store_id', b.id) order by b.store_open desc, b.distance_m nulls last, b.id)
      into items
    from (select s.id, s.name, s.banner_url, s.slug, c.store_open, c.distance_m
          from public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) c
          join public.stores s on s.id = c.store_id
          where s.banner_url ~ '^https://'
          order by c.store_open desc, c.distance_m nulls last, s.id
          offset p_offset limit p_limit + 1) b;
  end if;
  return public.homepage_page(items, p_limit);
end;
$$;

create function public.homepage_items_categories(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.homepage_page((
    select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'icon', i.icon,
             'image_url', i.image_url, 'tint', i.tint, 'soft', i.soft,
             'target_type', i.target_type, 'target_value', i.target_value))
    from (select * from public.homepage_live_items(p_section.id, p_ctx) l
          where l.item_type = 'category' offset p_offset limit p_limit + 1) i
  ), p_limit);
$$;

-- Hand-picked products first (manual, hybrid), then the ranking (automatic, hybrid).
create function public.homepage_items_featured_products(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  picked uuid[];
  manual jsonb := '[]'::jsonb;
  ranked jsonb := '[]'::jsonb;
  radius integer := public.homepage_radius(p_section, p_ctx);
begin
  if p_section.data_source in ('manual', 'hybrid') then
    select array_agg(l.product_id order by l.sort_order) into picked
    from public.homepage_live_items(p_section.id, p_ctx) l where l.item_type = 'product';
    select coalesce(jsonb_agg(public.homepage_product_json(b.product_id, b.store_id, b.name,
             b.image_url, b.price_vnd, b.sale_price_vnd, b.variant_price_vnd, b.has_variants,
             b.distance_m, b.available, jsonb_build_object('pinned', true)) order by b.ord), '[]')
      into manual
    from public.homepage_products_by_ids(picked, p_ctx) b
    where b.available and (b.distance_m is null or b.distance_m <= radius);
  end if;
  if p_section.data_source <> 'manual' then
    select coalesce(jsonb_agg(public.homepage_product_json(r.product_id, r.store_id, r.name,
             r.image_url, r.price_vnd, r.sale_price_vnd, r.variant_price_vnd, r.has_variants,
             r.distance_m, true, jsonb_build_object('sold_30d', r.sold_30d, 'score', r.score))
             order by r.score desc, r.product_id), '[]')
      into ranked
    from (select * from public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
            radius, coalesce(p_exclude, '{}') || coalesce(picked, '{}'), (p_ctx ->> 'cap')::integer)
          limit p_offset + p_limit + 1) r;
  end if;
  return public.homepage_page((
    select jsonb_agg(e order by o) from jsonb_array_elements(manual || ranked)
      with ordinality as t(e, o) where o > p_offset), p_limit);
end;
$$;

create function public.homepage_items_favorite_products(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ids uuid[];
begin
  if p_ctx ->> 'uid' is null then return jsonb_build_object('items', '[]'::jsonb, 'has_more', false); end if;
  select array_agg(f.product_id order by f.created_at desc) into ids
  from (select * from public.customer_product_favorites
        where user_id = (p_ctx ->> 'uid')::uuid order by created_at desc
        offset p_offset limit p_limit + 1) f;
  return public.homepage_page((
    select jsonb_agg(public.homepage_product_json(b.product_id, b.store_id, b.name, b.image_url,
             b.price_vnd, b.sale_price_vnd, b.variant_price_vnd, b.has_variants, b.distance_m,
             b.available, jsonb_build_object('favorite', true)) order by b.ord)
    from public.homepage_products_by_ids(ids, p_ctx) b), p_limit);
end;
$$;

-- Stores by id with today's state (favourites, recent views), in the order given.
create function public.homepage_stores_by_ids(p_ids uuid[], p_ctx jsonb, p_extra jsonb[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(public.homepage_store_json(s.id, d.d,
           s.status = 'active' and public.store_open_now(s.accepts_orders, s.order_hours),
           case when d.d is null then null else s.delivery_enabled and d.d <= s.delivery_radius_m end,
           coalesce(p_extra[ids.ord], '{}'::jsonb)) order by ids.ord)
  from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as ids(id, ord)
  join public.stores s on s.id = ids.id and s.status in ('active', 'paused')
  cross join lateral (select case when p_ctx ->> 'lat' is null or s.latitude is null then null
      else public.distance_m((p_ctx ->> 'lat')::double precision, (p_ctx ->> 'lng')::double precision,
                             s.latitude, s.longitude) end as d) d;
$$;

create function public.homepage_items_favorite_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ids uuid[]; extra jsonb[];
begin
  if p_ctx ->> 'uid' is null then return jsonb_build_object('items', '[]'::jsonb, 'has_more', false); end if;
  select array_agg(f.store_id order by f.created_at desc),
         array_agg(jsonb_build_object('favorite', true, 'favorited_at', f.created_at) order by f.created_at desc)
    into ids, extra
  from (select * from public.customer_store_favorites where user_id = (p_ctx ->> 'uid')::uuid
        order by created_at desc offset p_offset limit p_limit + 1) f;
  return public.homepage_page(public.homepage_stores_by_ids(ids, p_ctx, extra), p_limit);
end;
$$;

create function public.homepage_items_recent_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ids uuid[]; extra jsonb[]; cap integer := (p_ctx ->> 'recent_limit')::integer;
begin
  if p_ctx ->> 'uid' is null then return jsonb_build_object('items', '[]'::jsonb, 'has_more', false); end if;
  select array_agg(v.store_id order by v.viewed_at desc),
         array_agg(jsonb_build_object('viewed_at', v.viewed_at) order by v.viewed_at desc)
    into ids, extra
  from (select * from public.customer_store_views where user_id = (p_ctx ->> 'uid')::uuid
        order by viewed_at desc offset p_offset
        limit least(p_limit + 1, greatest(cap - p_offset, 0))) v;
  return public.homepage_page(public.homepage_stores_by_ids(ids, p_ctx, extra),
                              least(p_limit, greatest(cap - p_offset, 0)));
end;
$$;

-- Around the place: open stores first, then nearest (settings.sort = 'rating' ranks by rating).
-- settings.require_delivery keeps only stores that deliver to the place.
create function public.homepage_items_nearby_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.homepage_page((
    select jsonb_agg(public.homepage_store_json(c.store_id, c.distance_m, c.store_open, c.delivers)
             order by c.store_open desc,
                      case when p_section.settings ->> 'sort' = 'rating'
                           then -((c.rating_avg * c.rating_count + 20) / (c.rating_count + 5)) end,
                      c.distance_m nulls last, c.store_id)
    from (select * from public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) c
          where p_ctx ->> 'lat' is not null
            and (not coalesce((p_section.settings ->> 'require_delivery')::boolean, false) or c.delivers)
          order by c.store_open desc,
                   case when p_section.settings ->> 'sort' = 'rating'
                        then -((c.rating_avg * c.rating_count + 20) / (c.rating_count + 5)) end,
                   c.distance_m nulls last, c.store_id
          offset p_offset limit p_limit + 1) c
  ), p_limit);
$$;

-- "Được yêu thích": open stores customers rate highly (Bayesian rating) and order often.
create function public.homepage_items_popular_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.homepage_page((
    select jsonb_agg(public.homepage_store_json(c.store_id, c.distance_m, c.store_open, c.delivers,
             jsonb_build_object('score', c.sc)) order by c.sc desc, c.store_id)
    from (select x.*, round((((x.rating_avg * x.rating_count + 4.0 * 3) / (x.rating_count + 3))
                            + log(1 + x.orders_30d::numeric) * 0.3)::numeric, 4) as sc
          from public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) x
          where x.store_open and (x.rating_count > 0 or x.orders_30d > 0)
          order by sc desc, x.store_id offset p_offset limit p_limit + 1) c
  ), p_limit);
$$;

-- Units sold in settings.window (24h, 7d or 30d; default 7d), at most per_store_cap per store.
create function public.homepage_items_best_selling_products(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select coalesce(nullif(p_section.settings ->> 'window', ''), '7d') as win),
  r as (
    select r.*, case w.win when '24h' then r.sold_24h when '30d' then r.sold_30d else r.sold_7d end as sold
    from w, public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
           public.homepage_radius(p_section, p_ctx), p_exclude, (p_ctx ->> 'cap')::integer) r
  )
  select public.homepage_page((
    select jsonb_agg(public.homepage_product_json(x.product_id, x.store_id, x.name, x.image_url,
             x.price_vnd, x.sale_price_vnd, x.variant_price_vnd, x.has_variants, x.distance_m, true,
             jsonb_build_object('sold', x.sold, 'window', (select win from w)))
             order by x.sold desc, x.score desc, x.product_id)
    from (select * from r where r.sold > 0 order by r.sold desc, r.score desc, r.product_id
          offset p_offset limit p_limit + 1) x
  ), p_limit);
$$;

-- Sale price below the regular price, today (products have no sale dates: the price is the rule).
create function public.homepage_items_discounted_products(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.homepage_page((
    select jsonb_agg(public.homepage_product_json(x.product_id, x.store_id, x.name, x.image_url,
             x.price_vnd, x.sale_price_vnd, x.variant_price_vnd, x.has_variants, x.distance_m, true)
             order by x.discount desc, x.distance_m nulls last, x.product_id)
    from (select * from public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
            public.homepage_radius(p_section, p_ctx), p_exclude, (p_ctx ->> 'cap')::integer) r
          where r.discount > 0
          order by r.discount desc, r.distance_m nulls last, r.product_id
          offset p_offset limit p_limit + 1) x
  ), p_limit);
$$;

-- "Dành riêng cho bạn": the ranking plus boosts from the customer's own history (stores ordered
-- from, favourite or viewed stores, recent searches, usual price range). Without a signed-in
-- customer or any history, the plain ranking (popular around the place).
create function public.homepage_items_for_you(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (p_ctx ->> 'uid')::uuid;
  ordered uuid[]; liked uuid[]; viewed uuid[]; terms text[]; avg_price numeric;
  personal boolean := false;
  items jsonb;
begin
  if uid is not null then
    select array_agg(distinct o.store_id) into ordered from public.orders o
    where o.customer_user_id = uid and o.created_at >= now() - interval '90 days'
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at);
    select array_agg(store_id) into liked from public.customer_store_favorites where user_id = uid;
    select array_agg(store_id) into viewed from public.customer_store_views
      where user_id = uid and viewed_at >= now() - interval '30 days';
    select array_agg(t) into terms from (
      select distinct public.vn_fold(left(btrim(metadata ->> 'query'), 40)) as t
      from public.customer_interactions
      where user_id = uid and event_type = 'search' and created_at >= now() - interval '30 days'
        and char_length(btrim(coalesce(metadata ->> 'query', ''))) >= 2
      limit 10) q;
    select avg(i.unit_price_snapshot_vnd) into avg_price
    from public.orders o join public.order_items i on i.order_id = o.id and i.store_id = o.store_id
    where o.customer_user_id = uid and o.created_at >= now() - interval '90 days'
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at);
    personal := ordered is not null or liked is not null or viewed is not null
                or terms is not null or avg_price is not null;
  end if;
  select jsonb_agg(public.homepage_product_json(x.product_id, x.store_id, x.name, x.image_url,
           x.price_vnd, x.sale_price_vnd, x.variant_price_vnd, x.has_variants, x.distance_m, true,
           jsonb_build_object('score', x.total, 'personal', personal)) order by x.total desc, x.product_id)
    into items
  from (
    select r.*, r.score
      + case when r.store_id = any (coalesce(ordered, '{}')) then 0.15 else 0 end
      + case when r.store_id = any (coalesce(liked, '{}')) then 0.10 else 0 end
      + case when r.store_id = any (coalesce(viewed, '{}')) then 0.05 else 0 end
      + case when terms is not null and exists (
               select 1 from unnest(terms) t where strpos(public.vn_fold(r.name), t) > 0)
             then 0.20 else 0 end
      + case when avg_price is not null
                  and coalesce(r.sale_price_vnd, r.variant_price_vnd, r.price_vnd)
                      between avg_price * 0.5 and avg_price * 1.5
             then 0.10 else 0 end as total
    from public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
           public.homepage_radius(p_section, p_ctx), p_exclude, (p_ctx ->> 'cap')::integer) r
    order by total desc, r.product_id
    offset p_offset limit p_limit + 1) x;
  return public.homepage_page(items, p_limit)
    || jsonb_build_object('personal', personal);
end;
$$;

create function public.homepage_items_new_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.homepage_page((
    select jsonb_agg(public.homepage_store_json(c.store_id, c.distance_m, c.store_open, c.delivers,
             jsonb_build_object('is_new', true, 'created_at', c.created_at))
             order by coalesce(c.delivers, true) desc, c.store_open desc, c.created_at desc, c.store_id)
    from (select * from public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) x
          where x.created_at >= now() - make_interval(days => coalesce(
                  case when jsonb_typeof(p_section.settings -> 'days') = 'number'
                       then (p_section.settings ->> 'days')::numeric::integer end,
                  (p_ctx ->> 'new_store_days')::integer, 30))
          order by coalesce(x.delivers, true) desc, x.store_open desc, x.created_at desc, x.store_id
          offset p_offset limit p_limit + 1) c
  ), p_limit);
$$;

-- Dishes the customer ordered successfully, most often then most recently, at today's price.
create function public.homepage_items_reorder(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ids uuid[]; extra jsonb;
begin
  if p_ctx ->> 'uid' is null then return jsonb_build_object('items', '[]'::jsonb, 'has_more', false); end if;
  select array_agg(h.product_id order by h.times desc, h.last_at desc),
         jsonb_object_agg(h.product_id, jsonb_build_object('times_ordered', h.times, 'last_ordered_at', h.last_at))
    into ids, extra
  from (
    select i.product_id, count(distinct o.id) as times, max(o.created_at) as last_at
    from public.orders o
    join public.order_items i on i.order_id = o.id and i.store_id = o.store_id
    where o.customer_user_id = (p_ctx ->> 'uid')::uuid and i.product_id is not null
      and o.created_at >= now() - interval '180 days'
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at)
    group by i.product_id
    order by times desc, last_at desc
    limit 100) h;
  return public.homepage_page((
    select jsonb_agg(e order by o) from (
      select public.homepage_product_json(b.product_id, b.store_id, b.name, b.image_url, b.price_vnd,
               b.sale_price_vnd, b.variant_price_vnd, b.has_variants, b.distance_m, true,
               extra -> b.product_id::text) as e, b.ord as o
      from public.homepage_products_by_ids(ids, p_ctx) b
      where b.available
      order by b.ord offset p_offset limit p_limit + 1) x), p_limit);
end;
$$;

-- settings.slots: [{"from": "06:00", "to": "10:00", "title", "subtitle", "keywords": [...]}];
-- settings.timezone (default Asia/Ho_Chi_Minh). A slot whose "to" is before "from" runs past
-- midnight. Items: dishes whose name contains a keyword (accents ignored), best ranked first.
create function public.homepage_items_time_based(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := coalesce(nullif(p_section.settings ->> 'timezone', ''), 'Asia/Ho_Chi_Minh');
  local_time time := (now() at time zone tz)::time;
  slot jsonb;
  found jsonb;
  terms text[];
  items jsonb;
begin
  for slot in select e from jsonb_array_elements(coalesce(p_section.settings -> 'slots', '[]')) e loop
    if (slot ->> 'from')::time <= (slot ->> 'to')::time then
      if local_time >= (slot ->> 'from')::time and local_time < (slot ->> 'to')::time then
        found := slot; exit;
      end if;
    elsif local_time >= (slot ->> 'from')::time or local_time < (slot ->> 'to')::time then
      found := slot; exit;
    end if;
  end loop;
  if found is null then return jsonb_build_object('items', '[]'::jsonb, 'has_more', false); end if;
  select array_agg(public.vn_fold(k)) into terms
  from jsonb_array_elements_text(coalesce(found -> 'keywords', '[]')) k
  where char_length(btrim(k)) between 1 and 40;
  select jsonb_agg(public.homepage_product_json(x.product_id, x.store_id, x.name, x.image_url,
           x.price_vnd, x.sale_price_vnd, x.variant_price_vnd, x.has_variants, x.distance_m, true,
           jsonb_build_object('score', x.score)) order by x.score desc, x.product_id)
    into items
  from (select * from public.homepage_ranked_products(p_ctx, public.homepage_weights(p_section.settings),
          public.homepage_radius(p_section, p_ctx), p_exclude, (p_ctx ->> 'cap')::integer) r
        where terms is not null
          and exists (select 1 from unnest(terms) t where strpos(public.vn_fold(r.name), t) > 0)
        order by r.score desc, r.product_id
        offset p_offset limit p_limit + 1) x;
  return public.homepage_page(items, p_limit) || jsonb_strip_nulls(jsonb_build_object(
    'title', nullif(btrim(found ->> 'title'), ''), 'subtitle', nullif(btrim(found ->> 'subtitle'), ''),
    'slot', jsonb_build_object('from', found ->> 'from', 'to', found ->> 'to')));
end;
$$;

-- Published discount codes (get_public_store_promotions) of stores around the place.
create function public.homepage_items_vouchers(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.homepage_page((
    select jsonb_agg((to_jsonb(v) - 'distance_m') || jsonb_build_object('distance_m',
             case when v.distance_m is null then null else round(v.distance_m::numeric) end)
             order by v.distance_m nulls last, v.code)
    from (select g.*, c.distance_m from public.get_public_store_promotions() g
          join public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) c
            on c.store_id = g.store_id
          order by c.distance_m nulls last, g.code
          offset p_offset limit p_limit + 1) v
  ), p_limit);
$$;

-- Every store around the place (or every active store), nearest first; the app sorts it by tab.
create function public.homepage_items_all_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.homepage_page((
    select jsonb_agg(public.homepage_store_json(c.store_id, c.distance_m, c.store_open, c.delivers)
             order by c.distance_m nulls last, c.store_id)
    from (select * from public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) x
          order by x.distance_m nulls last, x.store_id offset p_offset limit p_limit + 1) c
  ), p_limit);
$$;

-- ---------------------------------------------------------------------------------------------
-- The homepage
-- ---------------------------------------------------------------------------------------------

create function public.homepage_context(p_lat double precision, p_lng double precision, p_province smallint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.recommendation_settings%rowtype;
  uid uuid := auth.uid();
  point_ok boolean := p_lat between -90 and 90 and p_lng between -180 and 180;
  returning_customer boolean := false;
begin
  select * into r from public.recommendation_settings where id;
  if uid is not null then
    select exists (select 1 from public.orders o where o.customer_user_id = uid
      and public.homepage_order_sold(o.status, o.payment_status::text, o.total_vnd,
                                     o.refund_amount_vnd, o.refunded_at)) into returning_customer;
  end if;
  return jsonb_build_object(
    'uid', uid,
    'lat', case when point_ok then p_lat end, 'lng', case when point_ok then p_lng end,
    'province', p_province, 'radius_m', coalesce(r.default_radius_m, 10000),
    'cap', coalesce(r.per_store_cap, 2), 'new_store_days', coalesce(r.new_store_days, 30),
    'recent_limit', coalesce(r.recent_store_limit, 20), 'returning', returning_customer);
end;
$$;

-- The item kind a section type returns.
create function public.homepage_item_kind(p_section_type text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_section_type = 'banners' then 'banner'
    when p_section_type = 'categories' then 'category'
    when p_section_type = 'vouchers' then 'voucher'
    when p_section_type in ('favorite_stores', 'recent_stores', 'nearby_stores', 'popular_stores',
                            'new_stores', 'all_stores') then 'store'
    else 'product' end;
$$;

-- Whether a section applies to this customer now (schedule, province, audience, login).
create function public.homepage_section_applies(p_section public.homepage_sections, p_ctx jsonb)
returns boolean language sql stable set search_path = '' as $$
  select p_section.is_active and p_section.status = 'published'
    and (p_section.start_at is null or p_section.start_at <= now())
    and (p_section.end_at is null or p_section.end_at > now())
    and (p_section.province_codes is null
         or (p_ctx ->> 'province')::smallint = any (p_section.province_codes))
    and (not p_section.requires_login or p_ctx ->> 'uid' is not null)
    and case p_section.audience
          when 'guest' then p_ctx ->> 'uid' is null
          when 'signed_in' then p_ctx ->> 'uid' is not null
          when 'new_customer' then p_ctx ->> 'uid' is not null and not (p_ctx ->> 'returning')::boolean
          when 'returning' then (p_ctx ->> 'returning')::boolean
          else true end;
$$;

-- One section as JSON, or null when it fails (the error is not shown to the customer).
create function public.homepage_section_json(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  resolver text := 'homepage_items_' || p_section.section_type;
  res jsonb;
  guest_local boolean := p_ctx ->> 'uid' is null
    and p_section.section_type in ('favorite_stores', 'recent_stores')
    and coalesce((p_section.settings ->> 'guest_local')::boolean, false);
begin
  if to_regprocedure(format('public.%I(public.homepage_sections, jsonb, integer, integer, uuid[])', resolver)) is null then
    return null;
  end if;
  if guest_local then
    res := jsonb_build_object('items', '[]'::jsonb, 'has_more', false);
  else
    begin
      execute format('select public.%I($1, $2, $3, $4, $5)', resolver)
        into res using p_section, p_ctx, greatest(p_offset, 0), least(greatest(p_limit, 1), 100), p_exclude;
    exception when others then
      return null;
    end;
  end if;
  return jsonb_build_object(
    'id', p_section.id, 'code', p_section.code,
    'title', coalesce(res ->> 'title', p_section.title),
    'subtitle', coalesce(res ->> 'subtitle', nullif(p_section.subtitle, '')),
    'description', nullif(p_section.description, ''),
    'type', public.homepage_item_kind(p_section.section_type),
    'section_type', p_section.section_type, 'data_source', p_section.data_source,
    'layout', p_section.layout_type, 'icon', p_section.icon,
    'background_color', p_section.background_color, 'text_color', p_section.text_color,
    'sort_order', p_section.sort_order, 'show_view_all', p_section.show_view_all,
    'view_all', p_section.settings -> 'view_all',
    'empty_text', p_section.settings ->> 'empty_text',
    'hide_if_empty', p_section.hide_if_empty, 'minimum_items', p_section.minimum_items,
    'local', guest_local,
    'has_more', coalesce((res ->> 'has_more')::boolean, false),
    'personal', (res ->> 'personal')::boolean,
    'slot', res -> 'slot',
    'items', coalesce(res -> 'items', '[]'::jsonb));
end;
$$;

create function public.get_mobile_homepage(
  p_lat double precision default null,
  p_lng double precision default null,
  p_province_code smallint default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ctx jsonb := public.homepage_context(p_lat, p_lng, p_province_code);
  s public.homepage_sections;
  sec jsonb;
  n integer;
  used uuid[] := '{}';
  out jsonb := '[]'::jsonb;
begin
  for s in select * from public.homepage_sections h
           where h.is_active and h.status = 'published' order by h.sort_order, h.code loop
    continue when not public.homepage_section_applies(s, ctx);
    sec := public.homepage_section_json(s, ctx, 0, s.item_limit,
             case when coalesce((s.settings ->> 'dedupe')::boolean, false) then used else '{}' end);
    continue when sec is null;
    n := jsonb_array_length(sec -> 'items');
    continue when not (sec ->> 'local')::boolean and s.hide_if_empty and n < greatest(s.minimum_items, 1);
    if coalesce((s.settings ->> 'dedupe')::boolean, false) then
      used := used || coalesce((select array_agg((e ->> 'product_id')::uuid)
                                from jsonb_array_elements(sec -> 'items') e
                                where e ? 'product_id'), '{}');
    end if;
    out := out || jsonb_build_array(sec);
  end loop;
  return jsonb_build_object('sections', out, 'generated_at', now(),
    'signed_in', ctx ->> 'uid' is not null, 'has_location', ctx ->> 'lat' is not null);
end;
$$;

create function public.get_mobile_homepage_section(
  p_code text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_province_code smallint default null,
  p_offset integer default 0,
  p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ctx jsonb := public.homepage_context(p_lat, p_lng, p_province_code);
  s public.homepage_sections;
begin
  select * into s from public.homepage_sections h where h.code = left(coalesce(p_code, ''), 60);
  if not found or not public.homepage_section_applies(s, ctx) then return null; end if;
  return public.homepage_section_json(s, ctx, least(greatest(coalesce(p_offset, 0), 0), 1000),
                                      least(greatest(coalesce(p_limit, 20), 1), 50), '{}');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Favourites, recent views and events
-- ---------------------------------------------------------------------------------------------

-- Adds or removes a favourite of the signed-in customer (kind 'product' or 'store'); at most 500
-- of each kind. Returns whether it is now a favourite.
create function public.set_customer_favorite(p_kind text, p_id uuid, p_on boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); store uuid; changed integer;
begin
  if uid is null then raise exception 'Bạn cần đăng nhập.' using errcode = '28000'; end if;
  if p_kind = 'product' then
    if p_on then
      select p.store_id into store from public.products p join public.stores s on s.id = p.store_id
      where p.id = p_id and p.status = 'active' and s.status = 'active';
      if store is null then raise exception 'Không tìm thấy món.' using errcode = 'P0002'; end if;
      if (select count(*) from public.customer_product_favorites where user_id = uid) >= 500 then
        raise exception 'Bạn đã có quá nhiều món yêu thích.' using errcode = '54000';
      end if;
      insert into public.customer_product_favorites (user_id, product_id) values (uid, p_id)
      on conflict do nothing;
    else
      select p.store_id into store from public.products p where p.id = p_id;
      delete from public.customer_product_favorites where user_id = uid and product_id = p_id;
    end if;
    get diagnostics changed = row_count;
    if changed > 0 then
      insert into public.customer_interactions (user_id, event_type, product_id, store_id)
      values (uid, case when p_on then 'product_favorite' else 'product_unfavorite' end, p_id, store);
    end if;
  elsif p_kind = 'store' then
    if p_on then
      if not exists (select 1 from public.stores where id = p_id and status = 'active') then
        raise exception 'Không tìm thấy cửa hàng.' using errcode = 'P0002';
      end if;
      if (select count(*) from public.customer_store_favorites where user_id = uid) >= 500 then
        raise exception 'Bạn đã có quá nhiều quán yêu thích.' using errcode = '54000';
      end if;
      insert into public.customer_store_favorites (user_id, store_id) values (uid, p_id)
      on conflict do nothing;
    else
      delete from public.customer_store_favorites where user_id = uid and store_id = p_id;
    end if;
    get diagnostics changed = row_count;
    if changed > 0 then
      insert into public.customer_interactions (user_id, event_type, store_id)
      values (uid, case when p_on then 'store_favorite' else 'store_unfavorite' end, p_id);
    end if;
  else
    raise exception 'Loại yêu thích không hợp lệ.' using errcode = '22023';
  end if;
  return p_on;
end;
$$;

-- After sign-in: merges the favourite stores and recent views kept on the phone into the account
-- (at most 100 favourites and 50 views; times in the future are clamped to now).
create function public.sync_customer_local(p_store_favorites uuid[], p_recent_views jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Bạn cần đăng nhập.' using errcode = '28000'; end if;
  insert into public.customer_store_favorites (user_id, store_id)
  select uid, s.id from public.stores s
  where s.id = any ((coalesce(p_store_favorites, '{}'::uuid[]))[1:100]) and s.status = 'active'
    and (select count(*) from public.customer_store_favorites where user_id = uid) < 500
  on conflict do nothing;
  if jsonb_typeof(p_recent_views) = 'array' then
    insert into public.customer_store_views as v (user_id, store_id, viewed_at)
    select uid, s.id, max(least(coalesce((e ->> 'viewed_at')::timestamptz, now()), now()))
    from (select e from jsonb_array_elements(p_recent_views) e limit 50) x(e)
    join public.stores s on s.id::text = x.e ->> 'store_id' and s.status = 'active'
    group by s.id
    on conflict (user_id, store_id) do update set viewed_at = greatest(v.viewed_at, excluded.viewed_at);
  end if;
end;
$$;

-- Behaviour events from the app (signed-in customers only): at most 25 per call and 300 per
-- 10 minutes per customer; a repeated view, impression or homepage view within 30 minutes is
-- skipped. Checkout and completed orders are not accepted from the app. Returns counts.
create function public.track_customer_events(p_events jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  e jsonb;
  kind text;
  product uuid;
  store uuid;
  section text;
  pos integer;
  meta jsonb;
  accepted integer := 0;
  skipped integer := 0;
  recent integer;
  uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if uid is null then raise exception 'Bạn cần đăng nhập.' using errcode = '28000'; end if;
  if jsonb_typeof(p_events) <> 'array' then
    raise exception 'Dữ liệu không hợp lệ.' using errcode = '22023';
  end if;
  select count(*) into recent from public.customer_interactions
  where user_id = uid and created_at >= now() - interval '10 minutes';
  if recent >= 300 then
    return jsonb_build_object('accepted', 0, 'skipped', jsonb_array_length(p_events), 'limited', true);
  end if;
  for e in select x from jsonb_array_elements(p_events) with ordinality as t(x, o) where o <= 25 loop
    kind := e ->> 'event_type';
    if kind is null or kind not in ('homepage_view', 'section_impression', 'section_click',
        'product_view', 'store_view', 'product_click', 'store_click', 'search', 'add_to_cart') then
      skipped := skipped + 1; continue;
    end if;
    product := null; store := null;
    if coalesce(e ->> 'product_id', '') ~ uuid_re then
      select p.id, p.store_id into product, store from public.products p
      join public.stores s on s.id = p.store_id
      where p.id = (e ->> 'product_id')::uuid and p.status = 'active' and s.status = 'active';
    end if;
    if store is null and coalesce(e ->> 'store_id', '') ~ uuid_re then
      select s.id into store from public.stores s
      where s.id = (e ->> 'store_id')::uuid and s.status = 'active';
    end if;
    if (kind in ('product_view', 'product_click') and product is null)
       or (kind in ('store_view', 'store_click') and store is null) then
      skipped := skipped + 1; continue;
    end if;
    section := case when coalesce(e ->> 'section_code', '') ~ '^[a-z][a-z0-9_]{1,59}$'
                    then e ->> 'section_code' end;
    pos := case when coalesce(e ->> 'position', '') ~ '^[0-9]{1,3}$'
                then least((e ->> 'position')::integer, 500) end;
    meta := '{}'::jsonb;
    if kind = 'search' then
      if char_length(btrim(coalesce(e -> 'metadata' ->> 'query', ''))) < 1 then
        skipped := skipped + 1; continue;
      end if;
      meta := jsonb_build_object('query', left(btrim(e -> 'metadata' ->> 'query'), 80));
    elsif kind = 'add_to_cart' and coalesce(e -> 'metadata' ->> 'quantity', '') ~ '^[0-9]{1,3}$' then
      meta := jsonb_build_object('quantity', (e -> 'metadata' ->> 'quantity')::integer);
    end if;
    if kind in ('homepage_view', 'section_impression', 'product_view', 'store_view')
       and exists (select 1 from public.customer_interactions i
                   where i.user_id = uid and i.event_type = kind
                     and i.created_at >= now() - interval '30 minutes'
                     and i.product_id is not distinct from product
                     and i.store_id is not distinct from store
                     and i.section_code is not distinct from section) then
      skipped := skipped + 1;
    else
      insert into public.customer_interactions (user_id, event_type, product_id, store_id,
        section_code, position, metadata)
      values (uid, kind, product, store, section, pos, meta);
      accepted := accepted + 1;
    end if;
    if kind = 'store_view' then
      insert into public.customer_store_views as v (user_id, store_id, viewed_at)
      values (uid, store, now())
      on conflict (user_id, store_id) do update set viewed_at = excluded.viewed_at;
    end if;
  end loop;
  return jsonb_build_object('accepted', accepted,
    'skipped', skipped + greatest(jsonb_array_length(p_events) - 25, 0), 'limited', false);
end;
$$;

-- Checkout and completed orders of signed-in customers, recorded by the database itself. Never
-- blocks the order: any error here is ignored.
create function public.record_order_interaction()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.customer_user_id is not null then
      if tg_op = 'INSERT' then
        insert into public.customer_interactions (user_id, event_type, store_id, metadata)
        values (new.customer_user_id, 'checkout', new.store_id, '{}'::jsonb);
      elsif new.status = 'completed' and old.status is distinct from 'completed' then
        insert into public.customer_interactions (user_id, event_type, store_id, metadata)
        values (new.customer_user_id, 'order_completed', new.store_id, '{}'::jsonb);
      end if;
    end if;
  exception when others then null;
  end;
  return new;
end;
$$;
create trigger orders_record_interaction
  after insert or update of status on public.orders
  for each row execute function public.record_order_interaction();

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'homepage\_%'
             or p.proname in ('refresh_homepage_statistics', 'record_order_interaction')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
revoke all on function public.get_mobile_homepage(double precision, double precision, smallint) from public;
grant execute on function public.get_mobile_homepage(double precision, double precision, smallint) to anon, authenticated;
revoke all on function public.get_mobile_homepage_section(text, double precision, double precision, smallint, integer, integer) from public;
grant execute on function public.get_mobile_homepage_section(text, double precision, double precision, smallint, integer, integer) to anon, authenticated;
revoke all on function public.set_customer_favorite(text, uuid, boolean) from public, anon;
grant execute on function public.set_customer_favorite(text, uuid, boolean) to authenticated;
revoke all on function public.sync_customer_local(uuid[], jsonb) from public, anon;
grant execute on function public.sync_customer_local(uuid[], jsonb) to authenticated;
revoke all on function public.track_customer_events(jsonb) from public, anon;
grant execute on function public.track_customer_events(jsonb) to authenticated;
-- Pure scoring helper, so the ranking can be checked from SQL.
grant execute on function public.homepage_product_score(integer, integer, numeric, integer, integer,
  integer, double precision, integer, integer, integer, numeric, boolean, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Schedules: statistics every 15 minutes, events kept 90 days
-- ---------------------------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from cron.job where jobname = 'growdesk-homepage-statistics') then
    perform cron.unschedule('growdesk-homepage-statistics');
  end if;
  perform cron.schedule('growdesk-homepage-statistics', '*/15 * * * *',
    $job$select public.refresh_homepage_statistics()$job$);
  if exists (select 1 from cron.job where jobname = 'growdesk-customer-interactions-retention') then
    perform cron.unschedule('growdesk-customer-interactions-retention');
  end if;
  perform cron.schedule('growdesk-customer-interactions-retention', '40 3 * * *',
    $job$delete from public.customer_interactions where created_at < now() - interval '90 days'$job$);
end $$;

select public.refresh_homepage_statistics();

-- ---------------------------------------------------------------------------------------------
-- Default sections (the order the app showed until now, plus the new ones). Admins can change,
-- turn off or reorder them; no sample data: banners fall back to store cover photos.
-- ---------------------------------------------------------------------------------------------

insert into public.homepage_sections (code, title, subtitle, section_type, data_source, layout_type,
  sort_order, item_limit, minimum_items, hide_if_empty, requires_login, show_view_all, settings) values
  ('banners', 'Banner', '', 'banners', 'manual', 'banner_slider', 10, 6, 1, true, false, false,
   '{"fallback": "store_banners"}'),
  ('categories', 'Danh mục', '', 'categories', 'manual', 'category_grid', 20, 8, 1, true, false, false, '{}'),
  ('time_based', 'Gợi ý theo khung giờ', '', 'time_based', 'time_based', 'horizontal_scroll', 30, 10, 1, true, false, false,
   '{"dedupe": true, "timezone": "Asia/Ho_Chi_Minh", "slots": [
     {"from": "06:00", "to": "10:00", "title": "Bữa sáng ngon miệng", "subtitle": "Phở, bánh mì, xôi nóng hổi", "keywords": ["phở", "bánh mì", "xôi", "bún", "cháo"]},
     {"from": "10:00", "to": "13:30", "title": "Trưa nay ăn gì?", "subtitle": "Cơm, bún, mì cho bữa trưa", "keywords": ["cơm", "bún", "mì", "phở"]},
     {"from": "13:30", "to": "17:00", "title": "Ăn vặt buổi chiều", "subtitle": "Trà sữa, bánh ngọt, đồ ăn vặt", "keywords": ["trà sữa", "trà", "bánh", "nem", "xúc xích", "khoai", "nước"]},
     {"from": "17:00", "to": "21:00", "title": "Bữa tối hấp dẫn", "subtitle": "Cơm, lẩu, đồ nướng", "keywords": ["cơm", "lẩu", "nướng", "gà", "mì"]},
     {"from": "21:00", "to": "06:00", "title": "Ăn đêm cùng bạn", "subtitle": "Cháo, mì, đồ ăn nhanh", "keywords": ["cháo", "mì", "gà rán", "xúc xích", "khoai", "bánh mì"]}
   ]}'),
  ('nearby_stores', 'Cửa hàng gần bạn', 'Quán quanh địa chỉ giao hàng của bạn', 'nearby_stores', 'location_based', 'store_list', 40, 4, 1, false, false, true,
   '{"view_all": {"type": "all_stores", "value": "near"}, "empty_text": "Chưa có cửa hàng nào quanh bạn."}'),
  ('popular_stores', 'Được yêu thích', 'Khách chấm điểm cao và đặt nhiều', 'popular_stores', 'automatic', 'store_list', 50, 4, 1, true, false, true,
   '{"view_all": {"type": "all_stores", "value": "rating"}}'),
  ('favorite_stores', 'Quán yêu thích của bạn', 'Những quán bạn đã thả tim', 'favorite_stores', 'personalized', 'horizontal_scroll', 60, 10, 1, true, false, true,
   '{"guest_local": true, "view_all": {"type": "route", "value": "/favorites"}}'),
  ('vouchers', 'Ưu đãi dành cho bạn', 'Mã giảm giá của các quán quanh bạn', 'vouchers', 'location_based', 'horizontal_scroll', 70, 12, 1, false, false, false,
   '{"empty_text": "Các quán quanh bạn chưa có mã giảm giá nào."}'),
  ('reorder', 'Đặt lại món quen', 'Món bạn từng đặt, giá hôm nay', 'reorder', 'personalized', 'horizontal_scroll', 80, 10, 1, true, true, false, '{}'),
  ('featured_products', 'Món nổi bật', 'Được đặt nhiều ở các quán quanh bạn', 'featured_products', 'hybrid', 'horizontal_scroll', 90, 10, 1, true, false, true,
   '{"dedupe": true, "view_all": {"type": "section"}}'),
  ('for_you', 'Dành riêng cho bạn', 'Gợi ý theo món và quán bạn hay chọn', 'for_you', 'personalized', 'grid_2_columns', 100, 6, 2, true, false, true,
   '{"dedupe": true, "view_all": {"type": "section"}}'),
  ('favorite_products', 'Món yêu thích', 'Những món bạn đã thả tim', 'favorite_products', 'personalized', 'horizontal_scroll', 110, 10, 1, true, true, true,
   '{"view_all": {"type": "section"}}'),
  ('best_selling_products', 'Món bán chạy', 'Bán nhiều nhất 7 ngày qua', 'best_selling_products', 'automatic', 'product_list', 120, 5, 1, true, false, true,
   '{"dedupe": true, "window": "7d", "view_all": {"type": "section"}}'),
  ('discounted_products', 'Món đang giảm giá', 'Giá tốt ở các quán đang mở', 'discounted_products', 'automatic', 'horizontal_scroll', 130, 10, 1, true, false, true,
   '{"dedupe": true, "view_all": {"type": "route", "value": "/deals"}}'),
  ('new_stores', 'Cửa hàng mới', 'Vừa mở trên GrowDesk', 'new_stores', 'automatic', 'horizontal_scroll', 140, 10, 1, true, false, false, '{"days": 30}'),
  ('recent_stores', 'Quán đã xem', 'Những quán bạn mở gần đây', 'recent_stores', 'personalized', 'horizontal_scroll', 150, 10, 1, true, false, true,
   '{"guest_local": true, "view_all": {"type": "route", "value": "/viewed"}}'),
  ('all_stores', 'Tất cả cửa hàng', 'Đang mở nhận đơn', 'all_stores', 'location_based', 'store_list', 160, 100, 1, false, false, false,
   '{"empty_text": "Chưa có cửa hàng nào."}');

insert into public.homepage_section_items (section_id, item_type, title, icon, tint, soft,
  target_type, target_value, sort_order)
select s.id, 'category', c.title, c.icon, c.tint, c.soft, 'search', c.term, c.ord
from public.homepage_sections s,
  (values ('Đồ ăn', 'food', '#2563EB', '#E8F0FE', 'cơm', 1),
          ('Đồ uống', 'drink', '#0891B2', '#E0F7FA', 'trà', 2),
          ('Cà phê', 'coffee', '#92400E', '#FDF2E3', 'cà phê', 3),
          ('Đồ ăn nhanh', 'fastfood', '#EA580C', '#FFEFE2', 'gà rán', 4),
          ('Bún, phở', 'noodle', '#16A34A', '#E6F6EC', 'phở', 5),
          ('Bánh ngọt', 'cake', '#DB2777', '#FDECF5', 'bánh', 6),
          ('Ăn vặt', 'snack', '#7C3AED', '#F1EAFE', 'xúc xích', 7),
          ('Xem tất cả', 'all', '#334155', '#EEF2F7', null, 8)) as c(title, icon, tint, soft, term, ord)
where s.code = 'categories';

commit;
-- Rollback (in this order):
-- select cron.unschedule('growdesk-homepage-statistics');
-- select cron.unschedule('growdesk-customer-interactions-retention');
-- drop trigger orders_record_interaction on public.orders;
-- drop function public.record_order_interaction(), public.track_customer_events(jsonb),
--   public.sync_customer_local(uuid[], jsonb), public.set_customer_favorite(text, uuid, boolean),
--   public.get_mobile_homepage_section(text, double precision, double precision, smallint, integer, integer),
--   public.get_mobile_homepage(double precision, double precision, smallint) and every public.homepage_* function;
-- drop function public.refresh_homepage_statistics();
-- drop table public.customer_interactions, public.customer_store_views, public.customer_store_favorites,
--   public.customer_product_favorites, public.product_statistics, public.store_statistics,
--   public.homepage_section_items, public.homepage_sections, public.recommendation_settings;
