-- Trang chủ app khách hàng as a real CMS (web /admin/content/mobile-home):
-- * Draft / Published / Archived for the whole page. Admins edit homepage_sections and
--   homepage_section_items (the draft, as before). "Xuất bản" (admin_publish_homepage) copies the
--   whole draft into homepage_published_sections / homepage_published_items, which are the only
--   thing the app reads, and keeps a snapshot in homepage_versions (the previous one becomes
--   archived). admin_restore_homepage_version copies a snapshot back into the draft.
--   homepage_config records when the draft last changed, so the page can say there are
--   unpublished changes. The current configuration is published as version 1 here, so the app
--   keeps the page it has today.
-- * New section types with renderers in the app: promo_stores (stores around with discounted
--   dishes or public codes), today_promotions (GrowDesk campaigns entered by admins, then the
--   public codes of stores around, each marked with its source), custom_content (a block of plain
--   text, an image and a button, from the section settings; never HTML).
-- * Categories may point at a business category (business_categories.slug):
--   get_mobile_category_stores lists the stores of that category around the customer.
-- * Banner images may be uploaded to platform-assets/homepage/ by admins with content.manage.
-- Nobody writes the published tables, the versions or the configuration directly: only the
-- security definer functions below, after checking content.manage.
begin;

-- New section types, item types and targets --------------------------------------------------

alter table public.homepage_sections drop constraint homepage_sections_section_type_check;
alter table public.homepage_sections add constraint homepage_sections_section_type_check
  check (section_type in (
    'banners', 'categories', 'featured_products', 'featured_stores', 'favorite_products',
    'favorite_stores', 'recent_stores', 'nearby_stores', 'popular_stores',
    'best_selling_products', 'discounted_products', 'for_you', 'new_stores', 'reorder',
    'time_based', 'vouchers', 'all_stores', 'promo_stores', 'today_promotions', 'custom_content'
  ));

alter table public.homepage_section_items drop constraint homepage_section_items_item_type_check;
alter table public.homepage_section_items add constraint homepage_section_items_item_type_check
  check (item_type in ('product', 'store', 'banner', 'category', 'promotion'));
alter table public.homepage_section_items drop constraint homepage_section_items_target_type_check;
alter table public.homepage_section_items add constraint homepage_section_items_target_type_check
  check (target_type in ('store', 'product', 'category', 'promotion', 'url', 'search', 'business_category'));
alter table public.homepage_section_items add constraint homepage_section_items_promotion_title_check
  check (item_type <> 'promotion' or title is not null);
alter table public.homepage_section_items add constraint homepage_section_items_business_category_check
  check (target_type is distinct from 'business_category'
         or target_value ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
alter table public.homepage_section_items add column created_by uuid references auth.users (id) on delete set null;
alter table public.homepage_section_items add column updated_by uuid references auth.users (id) on delete set null;
alter table public.homepage_sections add column created_by uuid references auth.users (id) on delete set null;

create or replace function public.homepage_item_kind(p_section_type text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_section_type = 'banners' then 'banner'
    when p_section_type = 'categories' then 'category'
    when p_section_type in ('vouchers', 'today_promotions') then 'voucher'
    when p_section_type = 'custom_content' then 'content'
    when p_section_type in ('favorite_stores', 'recent_stores', 'nearby_stores', 'popular_stores',
                            'new_stores', 'all_stores', 'featured_stores', 'promo_stores') then 'store'
    else 'product' end;
$$;

-- Published copy, versions and draft state ---------------------------------------------------

-- Same columns as the draft tables (the resolvers read rows of the draft types); no checks or
-- foreign keys: rows only come from the checked draft, and a product or store deleted after
-- publishing simply drops out (the resolvers join the live products and stores).
create table public.homepage_published_sections (like public.homepage_sections including defaults);
alter table public.homepage_published_sections add primary key (id);
create unique index homepage_published_sections_code_uidx on public.homepage_published_sections (code);
create index homepage_published_sections_order_idx on public.homepage_published_sections (sort_order, code);

create table public.homepage_published_items (like public.homepage_section_items including defaults);
alter table public.homepage_published_items add primary key (id);
create index homepage_published_items_section_idx on public.homepage_published_items (section_id, sort_order);

create table public.homepage_versions (
  id uuid primary key default gen_random_uuid(),
  version_no integer not null unique check (version_no > 0),
  status text not null check (status in ('published', 'archived')),
  note text not null default '' check (char_length(note) <= 200),
  snapshot jsonb not null check (jsonb_typeof(snapshot -> 'sections') = 'array'
                                 and jsonb_typeof(snapshot -> 'items') = 'array'),
  section_count integer not null default 0,
  item_count integer not null default 0,
  restored_from uuid references public.homepage_versions (id) on delete set null,
  published_by uuid references auth.users (id) on delete set null,
  published_at timestamptz not null default now()
);
create unique index homepage_versions_one_published_uidx on public.homepage_versions ((true))
  where status = 'published';
create index homepage_versions_recent_idx on public.homepage_versions (published_at desc);

create table public.homepage_config (
  id boolean primary key default true check (id),
  draft_changed_at timestamptz not null default now(),
  draft_changed_by uuid references auth.users (id) on delete set null,
  published_version_id uuid references public.homepage_versions (id) on delete set null,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null
);
insert into public.homepage_config (id) values (true);

-- Every change to the draft moves draft_changed_at, and stamps who changed a row.
create function public.homepage_draft_touched()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.homepage_config set draft_changed_at = now(), draft_changed_by = auth.uid() where id;
  return null;
end;
$$;
create trigger homepage_sections_draft_touched after insert or update or delete on public.homepage_sections
  for each statement execute function public.homepage_draft_touched();
create trigger homepage_section_items_draft_touched after insert or update or delete on public.homepage_section_items
  for each statement execute function public.homepage_draft_touched();

create function public.homepage_stamp_author()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, auth.uid()); end if;
    new.updated_by := auth.uid();
  end if;
  return new;
end;
$$;
create trigger homepage_sections_author before insert or update on public.homepage_sections
  for each row execute function public.homepage_stamp_author();
create trigger homepage_section_items_author before insert or update on public.homepage_section_items
  for each row execute function public.homepage_stamp_author();

alter table public.homepage_published_sections enable row level security;
alter table public.homepage_published_items enable row level security;
alter table public.homepage_versions enable row level security;
alter table public.homepage_config enable row level security;
create policy homepage_published_sections_admin_read on public.homepage_published_sections
  for select to authenticated using ((select public.has_platform_permission('content.manage')));
create policy homepage_published_items_admin_read on public.homepage_published_items
  for select to authenticated using ((select public.has_platform_permission('content.manage')));
create policy homepage_versions_admin_read on public.homepage_versions
  for select to authenticated using ((select public.has_platform_permission('content.manage')));
create policy homepage_config_admin_read on public.homepage_config
  for select to authenticated using ((select public.has_platform_permission('content.manage')));
revoke all on public.homepage_published_sections, public.homepage_published_items,
  public.homepage_versions, public.homepage_config from public, anon, authenticated;
grant select on public.homepage_published_sections, public.homepage_published_items,
  public.homepage_versions, public.homepage_config to authenticated;

-- The app reads published items, the admin preview the draft (ctx.source = 'draft').
create or replace function public.homepage_live_items(p_section_id uuid, p_ctx jsonb)
returns setof public.homepage_section_items
language sql stable security definer set search_path = '' as $$
  select i.* from (
    select d.* from public.homepage_section_items d
    where p_ctx ->> 'source' = 'draft' and d.section_id = p_section_id
    union all
    select (jsonb_populate_record(null::public.homepage_section_items, to_jsonb(p))).*
    from public.homepage_published_items p
    where coalesce(p_ctx ->> 'source', 'published') <> 'draft' and p.section_id = p_section_id
  ) i
  where i.is_active
    and (i.start_at is null or i.start_at <= now())
    and (i.end_at is null or i.end_at > now())
    and (i.province_codes is null or (p_ctx ->> 'province')::smallint = any (i.province_codes))
  order by i.sort_order, i.created_at;
$$;

-- New resolvers --------------------------------------------------------------------------------

-- Stores around the customer with a dish on sale or a public code; open ones first, nearest first.
create function public.homepage_items_promo_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  with deals as (
    select p.store_id, max(round(100.0 * (p.price_vnd - p.sale_price_vnd) / p.price_vnd))::integer as pct
    from public.products p
    where p.status = 'active' and not p.variants_enabled and p.sale_price_vnd is not null
      and p.price_vnd > 0 and p.sale_price_vnd < p.price_vnd
      and (p.stock_quantity is null or p.stock_quantity > 0)
    group by p.store_id
  ), codes as (
    select g.store_id, count(*)::integer as n from public.get_public_store_promotions() g group by g.store_id
  )
  select public.homepage_page((
    select jsonb_agg(public.homepage_store_json(x.store_id, x.distance_m, x.store_open, x.delivers,
             jsonb_build_object('badge', case when x.pct is not null then 'Giảm đến ' || x.pct || '%'
                                              else x.n || ' mã giảm giá' end))
             order by x.store_open desc, x.distance_m nulls last, x.store_id)
    from (select c.*, d.pct, k.n
          from public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) c
          left join deals d on d.store_id = c.store_id
          left join codes k on k.store_id = c.store_id
          where d.store_id is not null or k.store_id is not null
          order by c.store_open desc, c.distance_m nulls last, c.store_id
          offset p_offset limit p_limit + 1) x
  ), p_limit);
$$;

-- GrowDesk campaigns (hand-entered, display only: no code is created or applied) first, then the
-- public codes of stores around. Each item carries source 'growdesk' or 'store'.
create function public.homepage_items_today_promotions(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  platform jsonb;
  stores jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'source', 'growdesk', 'title', l.title,
           'subtitle', l.subtitle, 'tag', l.tag, 'image_url', l.image_url,
           'target_type', l.target_type, 'target_value', l.target_value, 'ends_at', l.end_at)
           order by l.sort_order, l.created_at), '[]')
    into platform
  from public.homepage_live_items(p_section.id, p_ctx) l where l.item_type = 'promotion';
  select coalesce(jsonb_agg((to_jsonb(v) - 'distance_m') || jsonb_build_object('source', 'store',
           'distance_m', case when v.distance_m is null then null else round(v.distance_m::numeric) end)
           order by v.distance_m nulls last, v.code), '[]')
    into stores
  from (select g.*, c.distance_m from public.get_public_store_promotions() g
        join public.homepage_store_candidates(p_ctx, public.homepage_radius(p_section, p_ctx)) c
          on c.store_id = g.store_id
        order by c.distance_m nulls last, g.code
        limit p_offset + p_limit + 1) v;
  return public.homepage_page((
    select jsonb_agg(e order by o) from jsonb_array_elements(platform || stores)
      with ordinality as t(e, o) where o > p_offset), p_limit);
end;
$$;

-- One block from the section settings: body (plain text, at most 600 characters), image_url
-- (https), button_label and a target. The app draws it as text; nothing is interpreted as HTML.
create function public.homepage_items_custom_content(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language sql stable security definer set search_path = '' as $$
  with c as (
    select left(nullif(btrim(coalesce(p_section.settings ->> 'body', '')), ''), 600) as body,
           case when p_section.settings ->> 'image_url' ~ '^https://' then left(p_section.settings ->> 'image_url', 1000) end as image_url,
           left(nullif(btrim(coalesce(p_section.settings ->> 'button_label', '')), ''), 30) as label,
           case when p_section.settings ->> 'target_type' in ('store', 'product', 'category', 'promotion', 'url', 'search', 'business_category')
                then p_section.settings ->> 'target_type' end as target_type,
           left(p_section.settings ->> 'target_value', 500) as target_value
  )
  select public.homepage_page(case when p_offset = 0 and (c.body is not null or c.image_url is not null)
    then jsonb_build_array(jsonb_build_object('id', p_section.id, 'body', c.body, 'image_url', c.image_url,
           'button_label', c.label, 'target_type', c.target_type,
           'target_value', case when c.target_type = 'url' and c.target_value !~ '^(https://|/)' then null
                                else c.target_value end))
    else '[]'::jsonb end, p_limit)
  from c;
$$;

revoke all on function public.homepage_items_promo_stores(public.homepage_sections, jsonb, integer, integer, uuid[]),
  public.homepage_items_today_promotions(public.homepage_sections, jsonb, integer, integer, uuid[]),
  public.homepage_items_custom_content(public.homepage_sections, jsonb, integer, integer, uuid[])
  from public, anon, authenticated;

-- The app: published configuration only --------------------------------------------------------

create or replace function public.get_mobile_homepage(
  p_lat double precision default null,
  p_lng double precision default null,
  p_province_code smallint default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ctx jsonb := public.homepage_context(p_lat, p_lng, p_province_code) || '{"source": "published"}';
  s public.homepage_sections;
  sec jsonb;
  n integer;
  used uuid[] := '{}';
  out jsonb := '[]'::jsonb;
  cfg public.homepage_config;
begin
  select * into cfg from public.homepage_config where id;
  for s in select (jsonb_populate_record(null::public.homepage_sections, to_jsonb(h))).*
           from public.homepage_published_sections h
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
    'version', (select v.version_no from public.homepage_versions v where v.id = cfg.published_version_id),
    'published_at', cfg.published_at,
    'signed_in', ctx ->> 'uid' is not null, 'has_location', ctx ->> 'lat' is not null);
end;
$$;

create or replace function public.get_mobile_homepage_section(
  p_code text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_province_code smallint default null,
  p_offset integer default 0,
  p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ctx jsonb := public.homepage_context(p_lat, p_lng, p_province_code) || '{"source": "published"}';
  s public.homepage_sections;
begin
  select (jsonb_populate_record(null::public.homepage_sections, to_jsonb(h))).* into s
  from public.homepage_published_sections h where h.code = left(coalesce(p_code, ''), 60);
  if s.id is null or not public.homepage_section_applies(s, ctx) then return null; end if;
  return public.homepage_section_json(s, ctx, least(greatest(coalesce(p_offset, 0), 0), 1000),
                                      least(greatest(coalesce(p_limit, 20), 1), 50), '{}');
end;
$$;

-- Stores of a business category (slug) around the customer, open ones first, nearest first;
-- shaped like a section ({title, items, has_more}). Null when the category does not exist.
create function public.get_mobile_category_stores(
  p_slug text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_offset integer default 0,
  p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ctx jsonb := public.homepage_context(p_lat, p_lng, null);
  cat public.business_categories;
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  off integer := least(greatest(coalesce(p_offset, 0), 0), 1000);
begin
  select * into cat from public.business_categories c where c.slug = left(coalesce(p_slug, ''), 100);
  if not found then return null; end if;
  return jsonb_build_object('title', cat.name, 'type', 'store') || public.homepage_page((
    select jsonb_agg(public.homepage_store_json(x.store_id, x.distance_m, x.store_open, x.delivers)
             order by x.store_open desc, x.distance_m nulls last, x.store_id)
    from (select c.* from public.homepage_store_candidates(ctx, (ctx ->> 'radius_m')::integer) c
          join public.stores s on s.id = c.store_id
          where s.business_category_id = cat.id
          order by c.store_open desc, c.distance_m nulls last, c.store_id
          offset off limit lim + 1) x
  ), lim);
end;
$$;
revoke all on function public.get_mobile_category_stores(text, double precision, double precision, integer, integer) from public;
grant execute on function public.get_mobile_category_stores(text, double precision, double precision, integer, integer)
  to anon, authenticated;

-- Admin: preview, publish, restore --------------------------------------------------------------

-- The page at a place from the draft (p_source 'draft', drafts and unpublished changes included)
-- or exactly as the app gets it (p_source 'published').
drop function public.admin_preview_mobile_homepage(double precision, double precision, smallint, boolean, boolean);
create function public.admin_preview_mobile_homepage(
  p_lat double precision default null,
  p_lng double precision default null,
  p_province_code smallint default null,
  p_source text default 'draft',
  p_as_guest boolean default true
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  draft_source boolean := coalesce(p_source, 'draft') <> 'published';
  ctx jsonb;
  s public.homepage_sections;
  sec jsonb;
  n integer;
  used uuid[] := '{}';
  out jsonb := '[]'::jsonb;
  skipped jsonb := '[]'::jsonb;
  draft boolean;
begin
  if not public.has_platform_permission('content.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  ctx := public.homepage_context(p_lat, p_lng, p_province_code)
         || jsonb_build_object('source', case when draft_source then 'draft' else 'published' end);
  if p_as_guest then ctx := ctx || jsonb_build_object('uid', null, 'returning', false); end if;
  for s in
    select d.* from public.homepage_sections d where draft_source and d.is_active
    union all
    select (jsonb_populate_record(null::public.homepage_sections, to_jsonb(h))).*
    from public.homepage_published_sections h where not draft_source and h.is_active and h.status = 'published'
    order by sort_order, code
  loop
    draft := s.status = 'draft';
    s.status := 'published';
    if not public.homepage_section_applies(s, ctx) then
      skipped := skipped || jsonb_build_array(jsonb_build_object('code', s.code, 'reason', 'rules'));
      continue;
    end if;
    sec := public.homepage_section_json(s, ctx, 0, s.item_limit,
             case when coalesce((s.settings ->> 'dedupe')::boolean, false) then used else '{}' end);
    if sec is null then
      skipped := skipped || jsonb_build_array(jsonb_build_object('code', s.code, 'reason', 'error'));
      continue;
    end if;
    n := jsonb_array_length(sec -> 'items');
    if not (sec ->> 'local')::boolean and s.hide_if_empty and n < greatest(s.minimum_items, 1) then
      skipped := skipped || jsonb_build_array(jsonb_build_object('code', s.code, 'reason', 'empty'));
      continue;
    end if;
    if coalesce((s.settings ->> 'dedupe')::boolean, false) then
      used := used || coalesce((select array_agg((e ->> 'product_id')::uuid)
                                from jsonb_array_elements(sec -> 'items') e
                                where e ? 'product_id'), '{}');
    end if;
    out := out || jsonb_build_array(sec || jsonb_build_object('draft', draft));
  end loop;
  return jsonb_build_object('sections', out, 'skipped', skipped, 'generated_at', now(),
    'source', case when draft_source then 'draft' else 'published' end,
    'signed_in', ctx ->> 'uid' is not null, 'has_location', ctx ->> 'lat' is not null);
end;
$$;
revoke all on function public.admin_preview_mobile_homepage(double precision, double precision, smallint, text, boolean)
  from public, anon;
grant execute on function public.admin_preview_mobile_homepage(double precision, double precision, smallint, text, boolean)
  to authenticated;

-- Copies the draft into the published tables in one transaction and records a version.
-- p_expected_change: draft_changed_at the admin saw; when the draft changed since, nothing is
-- published (errcode 40001) so a publish never includes edits the admin has not seen.
create function public.homepage_publish_snapshot(p_note text, p_by uuid, p_restored_from uuid)
returns public.homepage_versions language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.homepage_versions;
  snap jsonb;
begin
  snap := jsonb_build_object(
    'sections', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort_order, s.code) from public.homepage_sections s), '[]'),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.section_id, i.sort_order, i.created_at) from public.homepage_section_items i), '[]'));
  update public.homepage_versions set status = 'archived' where status = 'published';
  insert into public.homepage_versions (version_no, status, note, snapshot, section_count, item_count,
                                        restored_from, published_by)
  values ((select coalesce(max(version_no), 0) + 1 from public.homepage_versions), 'published',
          left(btrim(coalesce(p_note, '')), 200), snap,
          jsonb_array_length(snap -> 'sections'), jsonb_array_length(snap -> 'items'),
          p_restored_from, p_by)
  returning * into v;
  delete from public.homepage_published_items;
  delete from public.homepage_published_sections;
  insert into public.homepage_published_sections select * from public.homepage_sections;
  insert into public.homepage_published_items select * from public.homepage_section_items;
  update public.homepage_config
     set published_version_id = v.id, published_at = v.published_at, published_by = p_by
   where id;
  return v;
end;
$$;
revoke all on function public.homepage_publish_snapshot(text, uuid, uuid) from public, anon, authenticated;

create function public.admin_publish_homepage(p_note text default '', p_expected_change timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  cfg public.homepage_config;
  v public.homepage_versions;
begin
  if not public.has_platform_permission('content.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select * into cfg from public.homepage_config where id for update;
  if p_expected_change is not null and date_trunc('milliseconds', cfg.draft_changed_at) <> date_trunc('milliseconds', p_expected_change) then
    raise exception 'draft changed' using errcode = '40001';
  end if;
  v := public.homepage_publish_snapshot(p_note, auth.uid(), null);
  return jsonb_build_object('id', v.id, 'version_no', v.version_no, 'sections', v.section_count,
                            'items', v.item_count, 'published_at', v.published_at);
end;
$$;

-- Puts a version back into the draft (not published: the admin reviews, then publishes).
-- Hand-picked products or stores deleted since are left out; returns how many.
create function public.admin_restore_homepage_version(p_version_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.homepage_versions;
  dropped integer;
begin
  if not public.has_platform_permission('content.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  perform 1 from public.homepage_config where id for update;
  select * into v from public.homepage_versions where id = p_version_id;
  if not found then raise exception 'version not found' using errcode = 'P0002'; end if;
  delete from public.homepage_sections;
  insert into public.homepage_sections
  select * from jsonb_populate_recordset(null::public.homepage_sections, v.snapshot -> 'sections');
  insert into public.homepage_section_items
  select i.* from jsonb_populate_recordset(null::public.homepage_section_items, v.snapshot -> 'items') i
  where (i.product_id is null or exists (select 1 from public.products p where p.id = i.product_id))
    and (i.store_id is null or exists (select 1 from public.stores s where s.id = i.store_id));
  dropped := jsonb_array_length(v.snapshot -> 'items') - (select count(*) from public.homepage_section_items);
  return jsonb_build_object('version_no', v.version_no, 'sections', v.section_count, 'dropped_items', dropped);
end;
$$;

revoke all on function public.admin_publish_homepage(text, timestamptz),
  public.admin_restore_homepage_version(uuid) from public, anon;
grant execute on function public.admin_publish_homepage(text, timestamptz),
  public.admin_restore_homepage_version(uuid) to authenticated;
revoke all on function public.homepage_draft_touched(), public.homepage_stamp_author() from public, anon, authenticated;

-- Banner images: platform-assets/homepage/<uuid>.<ext>, uploaded by content.manage.
create policy platform_assets_homepage_staff_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'platform-assets'
  and (storage.foldername(name))[1] = 'homepage'
  and (select public.has_platform_permission('content.manage'))
);

-- Version 1: what the app shows today (published sections; drafts stay drafts).
select public.homepage_publish_snapshot('Bản đầu tiên, tạo khi nâng cấp lên quản lý phiên bản', null, null);
update public.homepage_config set draft_changed_at = published_at where id;

commit;

-- Down (manual):
-- drop policy platform_assets_homepage_staff_insert on storage.objects;
-- drop function public.admin_restore_homepage_version(uuid), public.admin_publish_homepage(text, timestamptz),
--   public.homepage_publish_snapshot(text, uuid, uuid), public.get_mobile_category_stores(text, double precision, double precision, integer, integer),
--   public.homepage_items_custom_content(public.homepage_sections, jsonb, integer, integer, uuid[]),
--   public.homepage_items_today_promotions(public.homepage_sections, jsonb, integer, integer, uuid[]),
--   public.homepage_items_promo_stores(public.homepage_sections, jsonb, integer, integer, uuid[]);
-- then restore get_mobile_homepage, get_mobile_homepage_section, homepage_live_items and
-- admin_preview_mobile_homepage from 202612170001 / 202612170005, and drop the new tables.
