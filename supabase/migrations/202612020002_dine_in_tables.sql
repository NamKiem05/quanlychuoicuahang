-- Dine-in ordering by table QR code, step 2 of 2 (run after 202612020001_dine_in_enum_values.sql).
--
-- A food store lists its tables; each table has a random QR token. A customer who scans it orders
-- without an account or a phone number. Every order round is its own order (one kitchen ticket per
-- round) tagged with the table; the staff confirms it like any order, serves it (ready -> completed)
-- and settles all unpaid rounds of the table at once ("table bill").
--
-- Tenant rule: anonymous functions find the store and the table ONLY from the QR token; nothing the
-- browser sends about the store or the table number is trusted. Store-side functions check
-- has_store_role (table setup and the feature switch: owner only).
begin;

-- 1. Store switch and tables ------------------------------------------------------------------

alter table public.stores add column dine_in_enabled boolean not null default false;
comment on column public.stores.dine_in_enabled is 'Customers can order from a table QR code (food stores only).';

create table public.store_tables (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40 and name = btrim(name)),
  area text not null default '' check (char_length(area) <= 40 and area = btrim(area)),
  -- 128 random bits; rotating it invalidates printed codes that leaked.
  qr_token text not null unique check (qr_token ~ '^[0-9a-f]{32}$'),
  is_active boolean not null default true,
  sort_order integer not null default 0 check (sort_order between 0 and 9999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);
create unique index store_tables_store_name_key on public.store_tables (store_id, lower(name));
create index store_tables_store_sort_idx on public.store_tables (store_id, sort_order, name);
create trigger store_tables_set_updated_at before update on public.store_tables
  for each row execute function public.set_updated_at();

alter table public.store_tables enable row level security;
revoke all on public.store_tables from public, anon, authenticated;
grant select on public.store_tables to authenticated;
-- Writes go through the store_* functions below (token generation, owner check, food check).
create policy store_tables_read_members on public.store_tables
  for select to authenticated using (public.has_store_role(store_id));

-- 2. Orders: table link, optional phone for dine-in ------------------------------------------

alter table public.orders
  add column table_id uuid,
  add column table_name_snapshot text check (table_name_snapshot is null or char_length(table_name_snapshot) between 1 and 40),
  add constraint orders_table_store_fkey foreign key (table_id, store_id)
    references public.store_tables (id, store_id) on delete restrict;
create index orders_open_table_bill_idx on public.orders (store_id, table_id, created_at)
  where table_id is not null and payment_status <> 'paid';

alter table public.orders alter column customer_phone drop not null;
alter table public.orders add constraint orders_dine_in_fields_check check (
  (fulfillment = 'dine_in') = (table_id is not null)
  and (fulfillment = 'dine_in') = (table_name_snapshot is not null)
  and (fulfillment = 'dine_in') = (payment_method = 'pay_at_counter')
  and (customer_phone is not null or fulfillment = 'dine_in')
);

-- Same as 202611190008_ghn_checkout_shipping.sql, plus dine-in (no delivery fields).
alter table public.orders drop constraint orders_delivery_fields_match_fulfillment_check;
alter table public.orders add constraint orders_delivery_fields_match_fulfillment_check check (
  (fulfillment in ('pickup', 'dine_in') and delivery_address is null and delivery_latitude is null
    and delivery_longitude is null and delivery_distance_m is null and delivery_fee_vnd = 0
    and ghn_shipping_quote is null)
  or (fulfillment = 'delivery' and delivery_address is not null and (
    (ghn_shipping_quote is null and delivery_latitude is not null and delivery_longitude is not null
      and delivery_distance_m is not null)
    or (ghn_shipping_quote is not null and delivery_latitude is null and delivery_longitude is null
      and delivery_distance_m is null)
  ))
);

-- 3. Store side: switch and table setup (owner, food stores) ---------------------------------

create function public.store_is_food(target_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.stores s
    join public.business_categories c on c.id = s.business_category_id
    where s.id = target_store and c.merchandise_mode = 'food'
  );
$$;
revoke all on function public.store_is_food(uuid) from public, anon, authenticated;

create function public.store_set_dine_in_enabled(p_store_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_enabled is null then raise exception 'invalid setting' using errcode = '22023'; end if;
  if p_enabled and not public.store_is_food(p_store_id) then
    raise exception 'dine-in is for food stores' using errcode = '22023';
  end if;
  update public.stores set dine_in_enabled = p_enabled where id = p_store_id;
end;
$$;

create function public.store_save_table(
  p_store_id uuid, p_table_id uuid, p_name text, p_area text, p_sort_order integer, p_is_active boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_area text := btrim(coalesce(p_area, ''));
  v_id uuid;
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not public.store_is_food(p_store_id) then
    raise exception 'dine-in is for food stores' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 40 or char_length(v_area) > 40
    or p_sort_order is null or p_sort_order not between 0 and 9999 or p_is_active is null then
    raise exception 'invalid table' using errcode = '22023';
  end if;

  if p_table_id is null then
    if (select count(*) from public.store_tables where store_id = p_store_id) >= 200 then
      raise exception 'too many tables' using errcode = '22023';
    end if;
    insert into public.store_tables (store_id, name, area, sort_order, is_active, qr_token)
    values (p_store_id, v_name, v_area, p_sort_order, p_is_active, encode(extensions.gen_random_bytes(16), 'hex'))
    returning id into v_id;
  else
    update public.store_tables
    set name = v_name, area = v_area, sort_order = p_sort_order, is_active = p_is_active
    where id = p_table_id and store_id = p_store_id
    returning id into v_id;
    if v_id is null then raise exception 'table not found' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end;
$$;

create function public.store_rotate_table_qr(p_store_id uuid, p_table_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.store_tables set qr_token = v_token where id = p_table_id and store_id = p_store_id;
  if not found then raise exception 'table not found' using errcode = 'P0002'; end if;
  return v_token;
end;
$$;

-- A table that already has orders cannot be deleted (it stays in their history): turn it off instead.
create function public.store_delete_table(p_store_id uuid, p_table_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if exists (select 1 from public.orders where store_id = p_store_id and table_id = p_table_id) then
    raise exception 'table has orders' using errcode = '23503';
  end if;
  delete from public.store_tables where id = p_table_id and store_id = p_store_id;
  if not found then raise exception 'table not found' using errcode = 'P0002'; end if;
end;
$$;

-- 4. Customer side (anonymous, by QR token) --------------------------------------------------

-- The table behind a QR token, while the store takes dine-in orders; null otherwise.
create function public.get_dine_in_table(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'store_slug', s.slug, 'store_name', s.name, 'table_name', t.name, 'table_area', t.area,
    'accepts_orders', s.accepts_orders
  )
  from public.store_tables t
  join public.stores s on s.id = t.store_id
  join public.business_categories c on c.id = s.business_category_id
  where coalesce(p_token, '') ~ '^[0-9a-f]{32}$' and t.qr_token = p_token
    and t.is_active and s.dine_in_enabled and s.status = 'active' and c.merchandise_mode = 'food';
$$;

-- Places one order round for the table. Product, option, stock and price checks, order hours and
-- plan limits are those of every order: the round goes through create_guest_order like online
-- orders (wrappers there also update the row they create), then becomes a dine-in order.
create function public.create_dine_in_order(
  p_token text, p_customer_name text, p_customer_note text, p_items jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  v_result := public.create_guest_order(
    v_table.slug, coalesce(nullif(v_name, ''), v_table.name), '0000000000', p_customer_note, p_items
  );
  update public.orders
  set customer_phone = null, fulfillment = 'dine_in', payment_method = 'pay_at_counter',
      payment_status = 'unpaid', table_id = v_table.id, table_name_snapshot = v_table.name
  where public_code = (v_result ->> 'public_code');

  return v_result || jsonb_build_object('table_name', v_table.name);
end;
$$;

-- Rounds placed from this device: only codes it holds, only for this table, only the last 24 hours.
create function public.track_dine_in_orders(p_token text, p_codes text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'public_code', o.public_code, 'status', o.status, 'payment_status', o.payment_status,
    'total_vnd', o.total_vnd, 'created_at', o.created_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', i.product_name_snapshot, 'quantity', i.quantity,
        'unit_price_vnd', i.unit_price_snapshot_vnd) order by i.created_at, i.id)
      from public.order_items i where i.order_id = o.id and i.store_id = o.store_id
    ), '[]'::jsonb)
  ) order by o.created_at), '[]'::jsonb)
  from public.store_tables t
  join public.orders o on o.table_id = t.id and o.store_id = t.store_id
  where coalesce(p_token, '') ~ '^[0-9a-f]{32}$' and t.qr_token = p_token
    and cardinality(p_codes) <= 30
    and o.public_code = any (select upper(btrim(c)) from unnest(p_codes) c)
    and o.created_at > now() - interval '24 hours';
$$;

-- 5. Store side: serving and the table bill --------------------------------------------------

-- Same as 202611180043_variant_checkout.sql, plus: a dine-in order goes from ready to completed (served).
create or replace function public.store_update_order_status(
  requested_store_id uuid,
  requested_order_id uuid,
  requested_status public.order_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_stock_item record;
  v_transition_allowed boolean := false;
begin
  if not (select public.has_store_role(requested_store_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where id = requested_order_id and store_id = requested_store_id
  for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if v_order.cancellation_request_status = 'pending' and requested_status <> 'cancelled' then
    raise exception 'cancellation request pending' using errcode = '22023';
  end if;

  v_transition_allowed :=
    (v_order.status = 'pending' and requested_status in ('confirmed', 'rejected', 'cancelled'))
    or (v_order.status = 'confirmed' and requested_status in ('preparing', 'cancelled'))
    or (v_order.status = 'preparing' and requested_status in ('ready', 'cancelled'))
    or (
      v_order.status = 'ready'
      and (
        (v_order.fulfillment in ('pickup', 'dine_in') and requested_status = 'completed')
        or (v_order.fulfillment = 'delivery' and requested_status = 'out_for_delivery')
      )
    )
    or (v_order.status = 'out_for_delivery' and v_order.fulfillment = 'delivery' and requested_status = 'completed');

  if not v_transition_allowed then
    raise exception 'invalid order status transition' using errcode = '22023';
  end if;

  if requested_status in ('rejected', 'cancelled') then
    for v_stock_item in
      select oi.product_id, sum(oi.quantity) as quantity
      from public.order_items as oi
      where oi.order_id = v_order.id
        and oi.store_id = requested_store_id
        and oi.product_id is not null
        and oi.variant_id is null
      group by oi.product_id
      order by oi.product_id
    loop
      update public.products
      set stock_quantity = least(2147483647::bigint, stock_quantity::bigint + v_stock_item.quantity)::integer
      where id = v_stock_item.product_id
        and store_id = requested_store_id
        and stock_quantity is not null;
    end loop;
  end if;

  if requested_status in ('rejected', 'cancelled') then
    for v_stock_item in
      select oi.variant_id, sum(oi.quantity) as quantity
      from public.order_items oi where oi.order_id = v_order.id and oi.store_id = requested_store_id and oi.variant_id is not null
      group by oi.variant_id order by oi.variant_id
    loop
      update public.product_variant_drafts set stock_quantity = stock_quantity + v_stock_item.quantity
      where id = v_stock_item.variant_id and store_id = requested_store_id;
    end loop;
  end if;

  update public.orders
  set status = requested_status,
      cancellation_request_status = case
        when requested_status = 'cancelled' and cancellation_request_status = 'pending' then 'approved'
        else cancellation_request_status
      end,
      cancellation_decided_at = case
        when requested_status = 'cancelled' and cancellation_request_status = 'pending' then now()
        else cancellation_decided_at
      end
  where id = requested_order_id;
end;
$$;

-- Marks the given rounds of one table as paid. The staff passes the rounds it showed on the bill,
-- so a round placed meanwhile is not paid by mistake. Rounds still awaiting confirmation must be
-- confirmed or rejected first. Sending the same paid bill again is accepted (double click).
create function public.store_settle_table_bill(p_store_id uuid, p_table_id uuid, p_order_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_requested integer := cardinality(array(select distinct unnest(p_order_ids)));
  v_found integer;
  v_unpaid integer;
  v_total bigint;
begin
  if not public.has_store_role(p_store_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_order_ids is null or v_requested not between 1 and 100 then
    raise exception 'invalid bill' using errcode = '22023';
  end if;

  perform 1 from public.orders
  where store_id = p_store_id and id = any (p_order_ids)
  order by id
  for update;

  select count(*), count(*) filter (where payment_status <> 'paid'), coalesce(sum(total_vnd), 0)
  into v_found, v_unpaid, v_total
  from public.orders
  where store_id = p_store_id and table_id = p_table_id and fulfillment = 'dine_in'
    and id = any (p_order_ids) and status not in ('cancelled', 'rejected');
  if v_found <> v_requested then
    raise exception 'table bill changed' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where store_id = p_store_id and id = any (p_order_ids) and status = 'pending') then
    raise exception 'table bill has unconfirmed orders' using errcode = '22023';
  end if;

  update public.orders
  set payment_status = 'paid', payment_confirmed_at = now(), payment_confirmed_by = auth.uid(),
      payment_confirmation_source = 'manual'
  where store_id = p_store_id and id = any (p_order_ids) and payment_status <> 'paid';

  return jsonb_build_object('orders', v_found, 'newly_paid', v_unpaid, 'total_vnd', v_total);
end;
$$;

-- 6. Grants ----------------------------------------------------------------------------------

revoke all on function public.store_set_dine_in_enabled(uuid, boolean) from public, anon, authenticated;
revoke all on function public.store_save_table(uuid, uuid, text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.store_rotate_table_qr(uuid, uuid) from public, anon, authenticated;
revoke all on function public.store_delete_table(uuid, uuid) from public, anon, authenticated;
revoke all on function public.store_settle_table_bill(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.get_dine_in_table(text) from public, anon, authenticated;
revoke all on function public.create_dine_in_order(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.track_dine_in_orders(text, text[]) from public, anon, authenticated;

grant execute on function public.store_set_dine_in_enabled(uuid, boolean) to authenticated;
grant execute on function public.store_save_table(uuid, uuid, text, text, integer, boolean) to authenticated;
grant execute on function public.store_rotate_table_qr(uuid, uuid) to authenticated;
grant execute on function public.store_delete_table(uuid, uuid) to authenticated;
grant execute on function public.store_settle_table_bill(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.get_dine_in_table(text) to anon, authenticated;
grant execute on function public.create_dine_in_order(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.track_dine_in_orders(text, text[]) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
