-- Staff take an order for a guest (no phone, or the guest asks a waiter): a round on a table's bill
-- or a takeaway order paid at the counter. Staff heard the order themselves, so it goes straight to
-- the kitchen (confirmed). Item, price, option, stock, sold-out, plan and order-hours checks are the
-- same as every other order: they run in create_guest_order and the order triggers.
begin;

alter table public.orders add column if not exists placed_by uuid references auth.users(id) on delete set null;
comment on column public.orders.placed_by is 'Staff member who took the order with store_create_staff_order; null for guest orders.';

-- A takeaway taken at the counter may have no phone (the guest is standing there); guest orders still need one.
alter table public.orders drop constraint if exists orders_dine_in_fields_check;
alter table public.orders add constraint orders_dine_in_fields_check check (
  ((fulfillment = 'dine_in'::public.fulfillment_method) = (table_id is not null))
  and ((fulfillment = 'dine_in'::public.fulfillment_method) = (table_name_snapshot is not null))
  and ((fulfillment = 'dine_in'::public.fulfillment_method) = (payment_method = 'pay_at_counter'::public.payment_method))
  and (customer_phone is not null or fulfillment = 'dine_in'::public.fulfillment_method or placed_by is not null)
);

create or replace function public.store_create_staff_order(
  p_store uuid, p_table uuid, p_customer_name text, p_customer_phone text, p_customer_note text, p_items jsonb
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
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
  v_result := public.create_guest_order(
    v_store.slug,
    coalesce(nullif(v_name, ''), case when p_table is null then 'Khách tại quầy' else v_table.name end),
    '0000000000', p_customer_note, p_items
  );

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

revoke all on function public.store_create_staff_order(uuid, uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.store_create_staff_order(uuid, uuid, text, text, text, jsonb) to authenticated;

commit;
