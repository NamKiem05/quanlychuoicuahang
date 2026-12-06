-- Menu import from photos (/dashboard/menu/import), decided 2026-12-06: owner and manager (menu.manage), food stores.
--   The server sends the photos to an AI model and shows the dishes it read as an editable draft; nothing is saved
--   until the merchant presses "Thêm vào thực đơn". Photos are not stored.
--   ai_menu_imports: one row per reading (who, how many photos, tokens, estimated cost), written by the server
--     with the service role only, so a member cannot erase what was used. Members with menu.manage can read it.
--   Quota: a store may read photos N times per calendar month (Vietnam time); N comes from the server
--     (AI_MENU_IMPORT_MONTHLY_LIMIT, default 10). A reading counts when it succeeded, when it used tokens, or
--     while it is still running (15 minutes at most), so failures that cost nothing are not counted.
--   import_menu_dishes(): the reviewed draft, in one transaction: categories found by name or created,
--     dishes created as drafts (status 'draft'), sizes as a required single-choice group "Kích cỡ".
--     The plan's product limit (enforce_plan_product_limit) still applies and cancels the whole import.
-- Rerunning: safe.
begin;

create table if not exists public.ai_menu_imports (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  requested_by uuid references auth.users (id) on delete set null,
  image_count integer not null check (image_count between 1 and 5),
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  model text check (model is null or char_length(model) <= 80),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_usd numeric(10, 6) check (cost_usd is null or cost_usd >= 0),
  dish_count integer not null default 0 check (dish_count >= 0),
  error_code text check (error_code is null or char_length(error_code) <= 60),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists ai_menu_imports_store_created_idx on public.ai_menu_imports (store_id, created_at desc);

alter table public.ai_menu_imports enable row level security;
revoke all on public.ai_menu_imports from public, anon, authenticated;
grant select on public.ai_menu_imports to authenticated;
grant select, insert, update on public.ai_menu_imports to service_role;
drop policy if exists ai_menu_imports_read on public.ai_menu_imports;
create policy ai_menu_imports_read on public.ai_menu_imports for select to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'));

/** Readings of this calendar month (Vietnam time) that count against the quota. Internal. */
create or replace function public.ai_menu_import_count(p_store uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.ai_menu_imports i
  where i.store_id = p_store
    and i.created_at >= (date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh')
    and (i.status = 'succeeded' or i.input_tokens > 0 or (i.status = 'running' and i.created_at > now() - interval '15 minutes'));
$$;

/** How many readings the store used this month; also the permission check of the page (menu.manage). */
create or replace function public.ai_menu_import_usage(p_store uuid)
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_store_permission(p_store, 'menu.manage') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return public.ai_menu_import_count(p_store);
end;
$$;

/** Server only (service role): takes one reading of the quota, or refuses when the month is used up. */
create or replace function public.start_ai_menu_import(p_store uuid, p_user uuid, p_images integer, p_monthly_limit integer)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_store is null or p_user is null or coalesce(p_images, 0) not between 1 and 5 or coalesce(p_monthly_limit, -1) not between 0 and 1000 then
    raise exception 'invalid import' using errcode = '22023';
  end if;
  -- One reading at a time per store, so two tabs cannot both take the last one.
  perform pg_advisory_xact_lock(hashtextextended('ai_menu_import:' || p_store::text, 0));
  if public.ai_menu_import_count(p_store) >= p_monthly_limit then
    raise exception 'ai import quota' using errcode = 'P0001';
  end if;
  insert into public.ai_menu_imports (store_id, requested_by, image_count) values (p_store, p_user, p_images)
  returning id into v_id;
  return v_id;
end;
$$;

/** Adds the reviewed dishes to the menu as drafts, in one transaction. Runs as the caller (RLS: menu.manage). */
create or replace function public.import_menu_dishes(p_store uuid, p_dishes jsonb)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_dish jsonb;
  v_size jsonb;
  v_name text;
  v_slug text;
  v_try text;
  v_suffix integer;
  v_category uuid;
  v_category_name text;
  v_category_slug text;
  v_sort integer;
  v_price bigint;
  v_min bigint;
  v_options jsonb;
  v_product uuid;
  v_dishes integer := 0;
  v_categories integer := 0;
begin
  if not public.has_store_permission(p_store, 'menu.manage') or public.get_store_merchandise_mode(p_store) <> 'food' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_dishes is null or jsonb_typeof(p_dishes) <> 'array' or jsonb_array_length(p_dishes) not between 1 and 300 then
    raise exception 'invalid dishes' using errcode = '22023';
  end if;
  select coalesce(max(sort_order), 0) into v_sort from public.categories where store_id = p_store;

  for v_dish in select value from jsonb_array_elements(p_dishes) loop
    v_name := btrim(coalesce(v_dish ->> 'name', ''));
    v_slug := coalesce(v_dish ->> 'slug', '');
    v_category_name := btrim(coalesce(v_dish ->> 'category', ''));
    v_category_slug := coalesce(v_dish ->> 'category_slug', '');
    if jsonb_typeof(v_dish) <> 'object' or char_length(v_name) not between 1 and 160
      or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) > 150
      or char_length(coalesce(v_dish ->> 'description', '')) > 2000
      or coalesce(v_dish ->> 'price_vnd', '') !~ '^\d{1,10}$'
      or char_length(v_category_name) > 100
      or (v_category_name <> '' and (v_category_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_category_slug) > 120))
      or jsonb_typeof(coalesce(v_dish -> 'sizes', '[]'::jsonb)) <> 'array' then
      raise exception 'invalid dish' using errcode = '22023';
    end if;
    v_price := (v_dish ->> 'price_vnd')::bigint;

    -- Category: an existing one with the same slug or name, else a new one at the end of the list.
    v_category := null;
    if v_category_name <> '' then
      select c.id into v_category from public.categories c
      where c.store_id = p_store and (c.slug = v_category_slug or lower(btrim(c.name)) = lower(v_category_name))
      order by (c.slug = v_category_slug) desc limit 1;
      if v_category is null then
        v_sort := v_sort + 1;
        insert into public.categories (store_id, name, slug, sort_order) values (p_store, v_category_name, v_category_slug, v_sort)
        returning id into v_category;
        v_categories := v_categories + 1;
      end if;
    end if;

    -- Sizes: the dish costs the smallest price; each size adds the difference.
    v_options := null;
    if jsonb_array_length(coalesce(v_dish -> 'sizes', '[]'::jsonb)) > 0 then
      if jsonb_array_length(v_dish -> 'sizes') not between 2 and 20 then
        raise exception 'invalid dish' using errcode = '22023';
      end if;
      v_min := null;
      for v_size in select value from jsonb_array_elements(v_dish -> 'sizes') loop
        if jsonb_typeof(v_size) <> 'object' or coalesce(v_size ->> 'price_vnd', '') !~ '^\d{1,10}$' then
          raise exception 'invalid dish' using errcode = '22023';
        end if;
        v_min := least(coalesce(v_min, (v_size ->> 'price_vnd')::bigint), (v_size ->> 'price_vnd')::bigint);
      end loop;
      v_price := v_min;
      select jsonb_agg(jsonb_build_object('name', btrim(s.value ->> 'name'),
        'price_adjustment_vnd', (s.value ->> 'price_vnd')::bigint - v_min) order by s.position)
      into v_options from jsonb_array_elements(v_dish -> 'sizes') with ordinality as s(value, position);
    end if;

    v_try := v_slug;
    v_suffix := 1;
    while exists (select 1 from public.products p where p.store_id = p_store and p.slug = v_try) loop
      v_suffix := v_suffix + 1;
      v_try := v_slug || '-' || v_suffix;
    end loop;

    insert into public.products (store_id, category_id, name, slug, description, price_vnd, status)
    values (p_store, v_category, v_name, v_try, btrim(coalesce(v_dish ->> 'description', '')), v_price, 'draft')
    returning id into v_product;
    if v_options is not null then
      perform public.store_save_product_option_group(v_product, null, 'Kích cỡ', 'single', true, v_options);
    end if;
    v_dishes := v_dishes + 1;
  end loop;

  return jsonb_build_object('dishes', v_dishes, 'categories', v_categories);
end;
$$;

revoke all on function public.ai_menu_import_count(uuid), public.ai_menu_import_usage(uuid),
  public.start_ai_menu_import(uuid, uuid, integer, integer), public.import_menu_dishes(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.ai_menu_import_usage(uuid), public.import_menu_dishes(uuid, jsonb) to authenticated;
grant execute on function public.start_ai_menu_import(uuid, uuid, integer, integer) to service_role;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): drop function public.import_menu_dishes(uuid, jsonb),
--   public.start_ai_menu_import(uuid, uuid, integer, integer), public.ai_menu_import_usage(uuid),
--   public.ai_menu_import_count(uuid); drop table public.ai_menu_imports;
