-- Dish sale price: a dish can show a struck-through original price and sell at a lower price.
-- No time window: the sale price applies while it is set; clear it to end the sale.
-- Order totals stay server-side: create_guest_order charges the sale price, and promotion codes
-- (create_guest_order_with_promotion / create_ghn_checkout_order) discount that already-reduced subtotal.
begin;

alter table public.products
  add column sale_price_vnd bigint,
  add constraint products_sale_price_below_price
    check (sale_price_vnd is null or (sale_price_vnd > 0 and sale_price_vnd < price_vnd));

comment on column public.products.sale_price_vnd is
  'Optional sale price for a product without variants; must be lower than price_vnd. NULL = no sale.';

-- Same body as 202611270004_short_order_codes.sql; only the base unit price now prefers sale_price_vnd.
-- Variant products keep charging their variant price.
create or replace function public.create_guest_order(
  requested_store_slug text,
  requested_customer_name text,
  requested_customer_phone text,
  requested_customer_note text,
  requested_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    and accepts_orders = true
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
      v_unit_price := coalesce(v_product.sale_price_vnd, v_product.price_vnd) + v_option_total;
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
      v_unit_price := coalesce(v_product.sale_price_vnd, v_product.price_vnd) + v_option_total;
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
$$;

-- Same as 202611270003_create_dish_with_options.sql, plus sale_price_vnd from the dish payload.
create or replace function public.create_dish_with_options(target_store uuid, dish jsonb, groups jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  dish_id uuid;
  group_data jsonb;
  category uuid := (dish->>'category_id')::uuid;
begin
  if not public.has_store_role(target_store) or public.get_store_merchandise_mode(target_store) <> 'food' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if category is not null and not exists (select 1 from public.categories where id=category and store_id=target_store) then
    raise exception 'invalid category';
  end if;
  if groups is null or jsonb_typeof(groups) <> 'array' or jsonb_array_length(groups) not between 1 and 40 then
    raise exception 'invalid option groups';
  end if;
  insert into public.products(store_id,category_id,name,slug,description,price_vnd,sale_price_vnd,stock_quantity,image_url,status)
  values(target_store,category,dish->>'name',dish->>'slug',dish->>'description',(dish->>'price_vnd')::bigint,
    (dish->>'sale_price_vnd')::bigint,(dish->>'stock_quantity')::integer,dish->>'image_url',(dish->>'status')::public.product_status)
  returning id into dish_id;
  for group_data in select value from jsonb_array_elements(groups) loop
    perform public.store_save_product_option_group(dish_id,null,group_data->>'name',group_data->>'mode',
      (group_data->>'required')::boolean,group_data->'options');
  end loop;
  return dish_id;
end $$;

commit;
