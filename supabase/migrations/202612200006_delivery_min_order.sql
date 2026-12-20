-- A store may deliver only orders whose item subtotal reaches a minimum (0 = no minimum).
alter table public.stores
  add column if not exists delivery_min_order_vnd bigint not null default 0
  check (delivery_min_order_vnd >= 0);

comment on column public.stores.delivery_min_order_vnd is
  'Smallest item subtotal (before discounts and delivery fee) a customer order needs for delivery; 0 means no minimum.';

-- Existing stores_read_public_or_member and stores_update_owner policies apply.
grant select (delivery_min_order_vnd) on public.stores to anon, authenticated;
grant update (delivery_min_order_vnd) on public.stores to authenticated;

-- Checkout inserts the order and turns it into a delivery order in the same transaction,
-- so the check runs on insert and when fulfillment becomes delivery while the order is new.
-- Orders taken by staff (placed_by set) are left to the store's judgement.
create or replace function public.enforce_delivery_min_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_minimum bigint;
begin
  if new.fulfillment is distinct from 'delivery'::public.fulfillment_method
    or new.placed_by is not null
    or (tg_op = 'UPDATE' and (old.fulfillment = new.fulfillment or new.created_at <> now())) then
    return new;
  end if;

  select delivery_min_order_vnd into v_minimum
  from public.stores
  where id = new.store_id;

  if coalesce(v_minimum, 0) > 0 and coalesce(new.subtotal_vnd, 0) < v_minimum then
    raise exception 'order subtotal is below the store delivery minimum of % VND', v_minimum
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_delivery_min_order() from public, anon, authenticated;

drop trigger if exists orders_enforce_delivery_min_order on public.orders;
create trigger orders_enforce_delivery_min_order
  before insert or update of fulfillment on public.orders
  for each row execute function public.enforce_delivery_min_order();
