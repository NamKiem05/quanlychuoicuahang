-- Super Admin "Quản lý trang chủ app" (web /admin/content/mobile-home):
-- * featured_stores: a section of hand-picked stores (manual), or picked ones first and then the
--   "Được yêu thích" ranking (hybrid / automatic). The app already draws store sections.
-- * admin_preview_mobile_homepage: the page as a customer would get it at a place, for admins with
--   content.manage, optionally with draft sections and as a guest. Same rules as
--   get_mobile_homepage; nothing is recorded.
-- * updated_at kept by the existing set_updated_at() trigger on both configuration tables.
-- Changes are written by the web page through RLS (homepage_*_admin policies, content.manage);
-- the page records each change in admin_activity_log.
begin;

alter table public.homepage_sections drop constraint homepage_sections_section_type_check;
alter table public.homepage_sections add constraint homepage_sections_section_type_check
  check (section_type in (
    'banners', 'categories', 'featured_products', 'featured_stores', 'favorite_products',
    'favorite_stores', 'recent_stores', 'nearby_stores', 'popular_stores',
    'best_selling_products', 'discounted_products', 'for_you', 'new_stores', 'reorder',
    'time_based', 'vouchers', 'all_stores'
  ));

create or replace function public.homepage_item_kind(p_section_type text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_section_type = 'banners' then 'banner'
    when p_section_type = 'categories' then 'category'
    when p_section_type = 'vouchers' then 'voucher'
    when p_section_type in ('favorite_stores', 'recent_stores', 'nearby_stores', 'popular_stores',
                            'new_stores', 'all_stores', 'featured_stores') then 'store'
    else 'product' end;
$$;

-- Hand-picked stores first (manual, hybrid; active ones within the radius, open or not), then
-- open stores ranked like popular_stores (automatic, hybrid).
create function public.homepage_items_featured_stores(
  p_section public.homepage_sections, p_ctx jsonb, p_offset integer, p_limit integer, p_exclude uuid[]
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  picked uuid[] := '{}';
  manual jsonb := '[]'::jsonb;
  ranked jsonb := '[]'::jsonb;
  radius integer := public.homepage_radius(p_section, p_ctx);
begin
  if p_section.data_source in ('manual', 'hybrid') then
    select coalesce(array_agg(l.store_id order by l.sort_order, l.created_at), '{}') into picked
    from public.homepage_live_items(p_section.id, p_ctx) l where l.item_type = 'store';
    select coalesce(jsonb_agg(public.homepage_store_json(c.store_id, c.distance_m, c.store_open,
             c.delivers, jsonb_build_object('pinned', true)) order by ids.ord), '[]')
      into manual
    from unnest(picked) with ordinality as ids(id, ord)
    join public.homepage_store_candidates(p_ctx, radius) c on c.store_id = ids.id;
  end if;
  if p_section.data_source <> 'manual' then
    select coalesce(jsonb_agg(public.homepage_store_json(c.store_id, c.distance_m, c.store_open,
             c.delivers, jsonb_build_object('score', c.sc)) order by c.sc desc, c.store_id), '[]')
      into ranked
    from (select x.*, round((((x.rating_avg * x.rating_count + 4.0 * 3) / (x.rating_count + 3))
                            + log(1 + x.orders_30d::numeric) * 0.3)::numeric, 4) as sc
          from public.homepage_store_candidates(p_ctx, radius) x
          where x.store_open and not (x.store_id = any (picked))
          order by sc desc, x.store_id limit p_offset + p_limit + 1) c;
  end if;
  return public.homepage_page((
    select jsonb_agg(e order by o) from jsonb_array_elements(manual || ranked)
      with ordinality as t(e, o) where o > p_offset), p_limit);
end;
$$;
revoke all on function public.homepage_items_featured_stores(public.homepage_sections, jsonb, integer, integer, uuid[])
  from public, anon, authenticated;

-- The page for admins: like get_mobile_homepage, with drafts (p_include_drafts) and as a guest
-- (p_as_guest: no personal sections or history). Raises for anyone without content.manage.
create function public.admin_preview_mobile_homepage(
  p_lat double precision default null,
  p_lng double precision default null,
  p_province_code smallint default null,
  p_include_drafts boolean default false,
  p_as_guest boolean default true
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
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
  ctx := public.homepage_context(p_lat, p_lng, p_province_code);
  if p_as_guest then ctx := ctx || jsonb_build_object('uid', null, 'returning', false); end if;
  for s in select * from public.homepage_sections h
           where h.is_active and (h.status = 'published' or p_include_drafts)
           order by h.sort_order, h.code loop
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
    'signed_in', ctx ->> 'uid' is not null, 'has_location', ctx ->> 'lat' is not null);
end;
$$;
revoke all on function public.admin_preview_mobile_homepage(double precision, double precision, smallint, boolean, boolean)
  from public, anon;
grant execute on function public.admin_preview_mobile_homepage(double precision, double precision, smallint, boolean, boolean)
  to authenticated;

create trigger homepage_sections_updated_at before update on public.homepage_sections
  for each row execute function public.set_updated_at();
create trigger homepage_section_items_updated_at before update on public.homepage_section_items
  for each row execute function public.set_updated_at();
create trigger recommendation_settings_updated_at before update on public.recommendation_settings
  for each row execute function public.set_updated_at();

commit;
-- Rollback:
-- drop trigger recommendation_settings_updated_at on public.recommendation_settings;
-- drop trigger homepage_section_items_updated_at on public.homepage_section_items;
-- drop trigger homepage_sections_updated_at on public.homepage_sections;
-- drop function public.admin_preview_mobile_homepage(double precision, double precision, smallint, boolean, boolean);
-- delete from public.homepage_sections where section_type = 'featured_stores';
-- drop function public.homepage_items_featured_stores(public.homepage_sections, jsonb, integer, integer, uuid[]);
-- then restore the section_type check and homepage_item_kind from 202612170001.
