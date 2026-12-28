-- Three separate store switches on the dashboard home, 2026-12-28:
--   * accepts_orders   online orders (website and app), as before, but no longer the orders taken in the store;
--   * dine_in_enabled  orders from the table QR codes, as before, now also while online orders are off;
--   * show_in_app      new: the store and its dishes appear in the app's lists (nearby, search, home, deals,
--                      flash sale). Hidden stores keep their website, table QR codes and direct links.
--
-- create_guest_order (5 arguments) refuses a store that does not accept online orders. The table QR and staff
-- functions call it too; they now mark their call with the transaction setting growdesk.order_channel. API
-- clients can neither call that function nor set the setting, and it is cleared right after the call.
--
-- A store that had paused everything (accepts_orders off) must not start receiving table orders by itself, so
-- its table orders are switched off once, when the new column is added; the owner turns them on again.
--
-- The functions below are the live definitions with only the lines about these switches changed.
-- Rerunning: safe.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stores' and column_name = 'show_in_app') then
    alter table public.stores add column show_in_app boolean not null default true;
    update public.stores set dine_in_enabled = false where dine_in_enabled and not accepts_orders;
  end if;
end $$;
comment on column public.stores.show_in_app is 'The store is listed in the customer app (nearby, search, home, deals); its website and links work either way.';
grant select (show_in_app) on public.stores to anon, authenticated;

create or replace function public.store_set_show_in_app(p_store_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_enabled is null then raise exception 'invalid setting' using errcode = '22023'; end if;
  update public.stores set show_in_app = p_enabled where id = p_store_id;
end;
$$;
revoke all on function public.store_set_show_in_app(uuid, boolean) from public, anon, authenticated;
grant execute on function public.store_set_show_in_app(uuid, boolean) to authenticated;

-- 1. Orders taken in the store do not depend on the online switch ------------------------------

create or replace function public.create_guest_order(requested_store_slug text, requested_customer_name text, requested_customer_phone text, requested_customer_note text, requested_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_store public.stores%rowtype;
  v_order_id uuid;
  v_public_code text;
  v_item jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variant_drafts%rowtype;
  v_option_group record;
  v_option record;
  v_quantity integer;
  v_selected_count integer;
  v_selected_option_ids uuid[];
  v_option_id uuid;
  v_option_id_text text;
  v_option_ids jsonb;
  v_option_total bigint;
  v_unit_price bigint;
  v_option_labels text;
  v_product_name_snapshot text;
  v_subtotal bigint := 0;
  v_phone_digits text;
begin
  if requested_store_slug is null or length(trim(requested_store_slug)) not between 1 and 80 then
    raise exception 'invalid store' using errcode = '22023';
  end if;
  if requested_customer_name is null or length(trim(requested_customer_name)) not between 1 and 120 then
    raise exception 'invalid customer name' using errcode = '22023';
  end if;
  v_phone_digits := regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g');
  if length(v_phone_digits) not between 9 and 16 then
    raise exception 'invalid customer phone' using errcode = '22023';
  end if;
  if length(coalesce(requested_customer_note, '')) > 500 then
    raise exception 'customer note is too long' using errcode = '22023';
  end if;
  if requested_items is null or jsonb_typeof(requested_items) <> 'array' then
    raise exception 'invalid items' using errcode = '22023';
  end if;
  if jsonb_array_length(requested_items) not between 1 and 30 then
    raise exception 'invalid items' using errcode = '22023';
  end if;

  select * into v_store
  from public.stores
  where slug = lower(trim(requested_store_slug))
    and status = 'active'
    and (accepts_orders or coalesce(current_setting('growdesk.order_channel', true), '') = 'store')
  for share;
  if not found then
    raise exception 'store is unavailable' using errcode = 'P0002';
  end if;

  -- Product row locks serialize checkout with both stock deductions and
  -- merchant edits to option groups. Stable ordering avoids multi-item deadlocks.
  for v_item in
    select item.value
    from jsonb_array_elements(requested_items) as item(value)
    order by item.value ->> 'product_id', coalesce(item.value -> 'option_ids', '[]'::jsonb)::text
  loop
    if jsonb_typeof(v_item) <> 'object'
      or coalesce(v_item ->> 'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(v_item ->> 'quantity', '') !~ '^[0-9]{1,2}$' then
      raise exception 'invalid item' using errcode = '22023';
    end if;
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity not between 1 and 20 then
      raise exception 'invalid quantity' using errcode = '22023';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
      and store_id = v_store.id
      and status = 'active'
    for update;
    if not found then
      raise exception 'product is unavailable' using errcode = 'P0002';
    end if;

    v_option_ids := coalesce(v_item -> 'option_ids', '[]'::jsonb);
    if jsonb_typeof(v_option_ids) <> 'array' then
      raise exception 'invalid product options' using errcode = '22023';
    end if;
    if jsonb_array_length(v_option_ids) > 40 then
      raise exception 'invalid product options' using errcode = '22023';
    end if;

    v_selected_option_ids := array[]::uuid[];
    v_option_total := 0;
    for v_option_id_text in
      select selected.value #>> '{}'
      from jsonb_array_elements(v_option_ids) as selected(value)
      order by selected.value #>> '{}'
    loop
      if coalesce(v_option_id_text, '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'invalid product options' using errcode = '22023';
      end if;
      v_option_id := v_option_id_text::uuid;
      if v_option_id = any(v_selected_option_ids) then
        raise exception 'duplicate product option' using errcode = '22023';
      end if;

      select o.id, o.name, o.price_adjustment_vnd, g.id as group_id, g.name as group_name
      into v_option
      from public.product_options as o
      join public.product_option_groups as g on g.id = o.group_id and g.store_id = o.store_id
      where o.id = v_option_id and g.product_id = v_product.id and g.store_id = v_store.id
      for share of o, g;
      if not found then
        raise exception 'product option is unavailable' using errcode = 'P0002';
      end if;

      v_selected_option_ids := array_append(v_selected_option_ids, v_option_id);
      v_option_total := v_option_total + v_option.price_adjustment_vnd;
    end loop;

    for v_option_group in
      select id, min_selections, max_selections
      from public.product_option_groups
      where product_id = v_product.id and store_id = v_store.id
      order by id
      for share
    loop
      select count(*) into v_selected_count
      from public.product_options as o
      where o.group_id = v_option_group.id and o.id = any(v_selected_option_ids);
      if v_selected_count < v_option_group.min_selections or v_selected_count > v_option_group.max_selections then
        raise exception 'product option selection is invalid' using errcode = '22023';
      end if;
    end loop;

    if v_product.variants_enabled then
      if coalesce(v_item ->> 'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'variant selection required' using errcode = '22023';
      end if;
      select * into v_variant from public.product_variant_drafts
      where id = (v_item ->> 'variant_id')::uuid and product_id = v_product.id and store_id = v_store.id for update;
      if not found or v_variant.stock_quantity < v_quantity then
        raise exception 'variant unavailable or out of stock' using errcode = 'P0002';
      end if;
      update public.product_variant_drafts set stock_quantity = stock_quantity - v_quantity where id = v_variant.id;
      v_unit_price := v_variant.price_vnd + v_option_total;
    else
      if v_item ? 'variant_id' and v_item ->> 'variant_id' is not null then
        raise exception 'product does not support variants' using errcode = '22023';
      end if;
      v_unit_price := case when v_item ? 'flash_item_id' then public.flash_line(v_item,v_product.id,v_option_total) else coalesce(v_product.sale_price_vnd, v_product.price_vnd) + v_option_total end;
    end if;
    if not v_product.variants_enabled and v_product.stock_quantity is not null then
      if v_product.stock_quantity < v_quantity then
        raise exception 'product is out of stock' using errcode = 'P0002';
      end if;
      update public.products
      set stock_quantity = stock_quantity - v_quantity
      where id = v_product.id;
    end if;
    v_subtotal := v_subtotal + (v_unit_price * v_quantity);
  end loop;

  loop
    v_public_code := 'MO-' || upper(encode(extensions.gen_random_bytes(4), 'hex'));
    insert into public.orders (
      store_id, public_code, customer_name, customer_phone, customer_note,
      fulfillment, payment_method, status, subtotal_vnd, total_vnd
    ) values (
      v_store.id, v_public_code, trim(requested_customer_name), trim(requested_customer_phone),
      coalesce(trim(requested_customer_note), ''), 'pickup', 'cash_on_pickup', 'pending',
      v_subtotal, v_subtotal
    ) on conflict (public_code) do nothing returning id into v_order_id;
    exit when found;
  end loop;

  for v_item in select item.value from jsonb_array_elements(requested_items) as item(value) loop
    v_quantity := (v_item ->> 'quantity')::integer;
    select * into v_product from public.products
    where id = (v_item ->> 'product_id')::uuid
      and store_id = v_store.id
      and status = 'active';

    v_option_ids := coalesce(v_item -> 'option_ids', '[]'::jsonb);
    v_selected_option_ids := array[]::uuid[];
    for v_option_id_text in select selected.value #>> '{}' from jsonb_array_elements(v_option_ids) as selected(value) loop
      v_selected_option_ids := array_append(v_selected_option_ids, v_option_id_text::uuid);
    end loop;
    select
      coalesce(sum(o.price_adjustment_vnd), 0),
      string_agg(g.name || ': ' || o.name, ', ' order by g.sort_order, o.sort_order)
    into v_option_total, v_option_labels
    from public.product_options as o
    join public.product_option_groups as g on g.id = o.group_id and g.store_id = o.store_id
    where o.id = any(v_selected_option_ids);

    v_product_name_snapshot := v_product.name;
    if v_product.variants_enabled then
      select * into strict v_variant from public.product_variant_drafts
      where id = (v_item ->> 'variant_id')::uuid and product_id = v_product.id and store_id = v_store.id;
      v_unit_price := v_variant.price_vnd + v_option_total;
      v_product_name_snapshot := v_product_name_snapshot || ' (' ||
        (select string_agg(e.key || ': ' || e.value, ', ' order by e.key) from jsonb_each_text(v_variant.attributes) e) || ')';
    else
      v_unit_price := case when v_item ? 'flash_item_id' then public.flash_line(v_item,v_product.id,v_option_total) else coalesce(v_product.sale_price_vnd, v_product.price_vnd) + v_option_total end;
    end if;
    if v_option_labels is not null then
      v_product_name_snapshot := v_product_name_snapshot || ' (' || v_option_labels || ')';
    end if;
    insert into public.order_items (
      order_id, store_id, product_id, product_name_snapshot,
      unit_price_snapshot_vnd, quantity, variant_id, variant_sku_snapshot, variant_attributes_snapshot
    ) values (
      v_order_id, v_store.id, v_product.id, v_product_name_snapshot,
      v_unit_price, v_quantity, case when v_product.variants_enabled then v_variant.id else null end,
      case when v_product.variants_enabled then v_variant.sku else null end,
      case when v_product.variants_enabled then v_variant.attributes else null end
    );
  end loop;

  return jsonb_build_object(
    'public_code', v_public_code,
    'status', 'pending',
    'total_vnd', v_subtotal
  );
end;
$function$;

create or replace function public.create_dine_in_order(p_token text, p_customer_name text, p_customer_note text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_table record;
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_result jsonb;
begin
  select t.id, t.name, s.slug into v_table
  from public.store_tables t
  join public.stores s on s.id = t.store_id
  join public.business_categories c on c.id = s.business_category_id
  where coalesce(p_token, '') ~ '^[0-9a-f]{32}$' and t.qr_token = p_token
    and t.is_active and s.dine_in_enabled and s.status = 'active' and c.merchandise_mode = 'food'
  for share of t;
  if not found then
    raise exception 'table is unavailable' using errcode = 'P0002';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'invalid customer name' using errcode = '22023';
  end if;
  -- A leaked photo of the code must not flood the kitchen: rounds wait for staff confirmation.
  if (select count(*) from public.orders where table_id = v_table.id and status = 'pending') >= 10 then
    raise exception 'too many pending table orders' using errcode = '22023';
  end if;

  -- create_guest_order requires a phone; the placeholder is removed in the same transaction.
  perform set_config('growdesk.order_channel', 'store', true);
  v_result := public.create_guest_order(
    v_table.slug, coalesce(nullif(v_name, ''), v_table.name), '0000000000', p_customer_note, p_items
  );
  perform set_config('growdesk.order_channel', '', true);
  update public.orders
  set customer_phone = null, fulfillment = 'dine_in', payment_method = 'pay_at_counter',
      payment_status = 'unpaid', table_id = v_table.id, table_name_snapshot = v_table.name
  where public_code = (v_result ->> 'public_code');

  return v_result || jsonb_build_object('table_name', v_table.name);
end;
$function$;

create or replace function public.store_create_staff_order(p_store uuid, p_table uuid, p_customer_name text, p_customer_phone text, p_customer_note text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_store public.stores%rowtype;
  v_table public.store_tables%rowtype;
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_phone text;
  v_result jsonb;
begin
  if not public.has_store_permission(p_store, 'orders.process') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if char_length(v_name) > 120 then
    raise exception 'invalid customer name' using errcode = '22023';
  end if;
  -- Optional, takeaway only: lets the counter call the guest when the order is ready.
  if p_table is null and btrim(coalesce(p_customer_phone, '')) <> '' then
    v_phone := public.normalize_contact_phone(p_customer_phone);
    if v_phone is null then
      raise exception 'invalid customer phone' using errcode = '22023';
    end if;
  end if;

  select s.* into v_store
  from public.stores s
  join public.business_categories c on c.id = s.business_category_id
  where s.id = p_store and c.merchandise_mode = 'food';
  if not found then
    raise exception 'store is unavailable' using errcode = 'P0002';
  end if;

  if p_table is not null then
    select * into v_table from public.store_tables
    where id = p_table and store_id = p_store and is_active
    for share;
    if not found then
      raise exception 'table is unavailable' using errcode = 'P0002';
    end if;
  end if;

  -- create_guest_order needs a phone; the placeholder is cleared below in the same transaction.
  perform set_config('growdesk.order_channel', 'store', true);
  v_result := public.create_guest_order(
    v_store.slug,
    coalesce(nullif(v_name, ''), case when p_table is null then 'Khách tại quầy' else v_table.name end),
    '0000000000', p_customer_note, p_items
  );

  perform set_config('growdesk.order_channel', '', true);
  update public.orders
  set customer_phone = v_phone,
      placed_by = auth.uid(),
      status = 'confirmed',
      fulfillment = case when p_table is null then 'pickup' else 'dine_in' end::public.fulfillment_method,
      payment_method = case when p_table is null then 'cash_on_pickup' else 'pay_at_counter' end::public.payment_method,
      payment_status = 'unpaid',
      table_id = p_table,
      table_name_snapshot = case when p_table is null then null else v_table.name end
  where public_code = (v_result ->> 'public_code') and store_id = p_store;

  return v_result || jsonb_build_object(
    'status', 'confirmed',
    'table_name', case when p_table is null then null else v_table.name end
  );
end;
$function$;

-- accepts_orders here means "this table can order"; the function only answers while table orders are on.
create or replace function public.get_dine_in_table(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'store_slug', s.slug, 'store_name', s.name, 'table_name', t.name, 'table_area', t.area,
    'accepts_orders', s.dine_in_enabled
  )
  from public.store_tables t
  join public.stores s on s.id = t.store_id
  join public.business_categories c on c.id = s.business_category_id
  where coalesce(p_token, '') ~ '^[0-9a-f]{32}$' and t.qr_token = p_token
    and t.is_active and s.dine_in_enabled and s.status = 'active' and c.merchandise_mode = 'food';
$function$;

-- 2. Stores hidden from the app ----------------------------------------------------------------

create or replace function public.get_nearby_stores(p_lat double precision, p_lng double precision, p_radius_m integer DEFAULT 7000, p_limit integer DEFAULT 100)
 RETURNS TABLE(store_id uuid, distance_m double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with q as (
    select least(greatest(coalesce(p_radius_m, 7000), 100), 50000)::double precision as radius,
           least(greatest(coalesce(p_limit, 100), 1), 200) as cap
  ),
  near as (
    select s.id, public.distance_m(p_lat, p_lng, s.latitude::double precision,
                                   s.longitude::double precision) as d
    from public.stores s, q
    where p_lat between -90 and 90 and p_lng between -180 and 180
      and s.status = 'active' and s.show_in_app
      and s.latitude is not null and s.longitude is not null
      -- Cheap box first: 1 degree of latitude is about 111 km.
      and s.latitude between p_lat - q.radius / 111000 and p_lat + q.radius / 111000
  )
  select near.id, near.d
  from near, q
  where near.d <= q.radius
  order by near.d
  limit (select cap from q);
$function$;

create or replace function public.get_nearby_stores_page(p_lat double precision, p_lng double precision, p_radius_m integer DEFAULT 10000, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0)
 RETURNS TABLE(store_id uuid, distance_m double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
      and s.status = 'active' and s.show_in_app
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
$function$;

create or replace function public.search_public_menu(p_term text)
 RETURNS TABLE(store_id uuid, product_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with q as (select public.vn_fold(left(btrim(coalesce(p_term, '')), 80)) as term)
  (
    select s.id, null::uuid
    from public.stores s, q
    where q.term <> '' and s.status = 'active' and s.show_in_app and strpos(public.vn_fold(s.name), q.term) > 0
    order by s.name
    limit 50
  )
  union all
  (
    select p.store_id, p.id
    from public.products p
    join public.stores s on s.id = p.store_id
    cross join q
    where q.term <> ''
      and s.status = 'active' and s.show_in_app
      and p.status = 'active'
      and strpos(public.vn_fold(p.name), q.term) > 0
    order by p.name
    limit 100
  );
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
   select s.id,public.menu_phrase(s.name) label,public.store_open_now(s.accepts_orders,s.order_hours) opened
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

create or replace function public.homepage_product_candidates(p_ctx jsonb, p_radius_m integer, p_open_only boolean)
 RETURNS TABLE(product_id uuid, store_id uuid, name text, image_url text, price_vnd bigint, sale_price_vnd bigint, variant_price_vnd bigint, has_variants boolean, created_at timestamp with time zone, distance_m double precision, store_open boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with pt as (
    select (p_ctx ->> 'lat')::double precision as lat, (p_ctx ->> 'lng')::double precision as lng
  ),
  st as (
    select s.id, s.accepts_orders, s.order_hours,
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
  select st.id, st.d, public.store_open_now(st.accepts_orders, st.order_hours),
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
           and public.store_open_now(s.accepts_orders, s.order_hours),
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
           s.status = 'active' and public.store_open_now(s.accepts_orders, s.order_hours),
           case when d.d is null then null else s.delivery_enabled and d.d <= s.delivery_radius_m end,
           coalesce(p_extra[ids.ord], '{}'::jsonb)) order by ids.ord)
  from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as ids(id, ord)
  join public.stores s on s.id = ids.id and s.status in ('active', 'paused') and s.show_in_app
  cross join lateral (select case when p_ctx ->> 'lat' is null or s.latitude is null then null
      else public.distance_m((p_ctx ->> 'lat')::double precision, (p_ctx ->> 'lng')::double precision,
                             s.latitude, s.longitude) end as d) d;
$function$;

create or replace function public.flash_list(mode text DEFAULT 'feed'::text, shop uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if mode='admin' then
   if public.has_platform_permission('content.manage') is not true then raise exception 'forbidden'; end if;
 elsif mode='owner' then
   if public.has_store_role(shop,array['owner']::public.store_member_role[]) is not true then raise exception 'forbidden'; end if;
 elsif mode is distinct from 'feed' then raise exception 'forbidden'; end if;
 return (select jsonb_build_object('now',now(),'slots',coalesce(jsonb_agg(
   to_jsonb(c)||jsonb_build_object('slot',s.id,'start',s.starts_at,'end',s.ends_at,'items',coalesce(d.items,'[]'::jsonb))
   order by s.starts_at),'[]'::jsonb))
 from public.flash_slots s join public.flash_campaigns c on c.id=s.campaign
 cross join lateral (
   select jsonb_agg(jsonb_build_object('id',i.id,'product',p.id,'name',p.name,'image',p.image_url,
     'slug',st.slug,'store',st.name,'price',i.price,'original',p.price_vnd,'quota',i.quota,
     'state',i.state,'sold',u.sold,'remaining',greatest(0,least(i.quota-u.sold,p.stock_quantity)))
     order by i.id) items
   from public.flash_items i join public.products p on p.id=i.product_id and p.store_id=i.store_id
   join public.stores st on st.id=i.store_id
   cross join lateral (select coalesce(sum(quantity),0) sold from public.flash_redemptions where item=i.id and released_at is null) u
   where i.slot=s.id and (mode='admin' or (mode='owner' and i.store_id=shop) or
     (mode='feed' and st.show_in_app and i.state='approved' and public.flash_store_ok(st,c.province)
      and p.status='active' and not p.variants_enabled and i.price<coalesce(p.sale_price_vnd,p.price_vnd)
      and i.price::numeric*100<=p.price_vnd::numeric*(100-c.min_discount)
      and (s.starts_at>now() or (public.store_open_now(st.accepts_orders,st.order_hours)
        and (p.sold_out_until is null or p.sold_out_until<=now())))))
 ) d
 where mode='admin' or (mode='owner' and exists(select 1 from public.stores st where st.id=shop and public.flash_store_ok(st,c.province))
   and (d.items is not null or (not c.paused and s.ends_at>now())))
 or (mode='feed' and not c.paused and s.ends_at>now() and d.items is not null));
end $function$;

commit;

notify pgrst, 'reload schema';
