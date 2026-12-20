-- A store may turn off pickup and take delivery orders only. At least one of the two stays on.
alter table public.stores
  add column if not exists pickup_enabled boolean not null default true;

alter table public.stores
  drop constraint if exists stores_pickup_or_delivery;
alter table public.stores
  add constraint stores_pickup_or_delivery check (pickup_enabled or delivery_enabled);

comment on column public.stores.pickup_enabled is
  'Customers may collect orders at the store; false means the store only delivers.';

-- Existing stores_read_public_or_member and stores_update_owner policies apply.
grant select (pickup_enabled) on public.stores to anon, authenticated;
grant update (pickup_enabled) on public.stores to authenticated;

-- Checkout inserts the order and sets its fulfillment later in the same transaction, so the
-- check runs at commit on the order as it ends up. Staff orders (placed_by set) are not limited.
create or replace function public.enforce_store_pickup_enabled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fulfillment public.fulfillment_method;
  v_placed_by uuid;
  v_pickup boolean;
begin
  select o.fulfillment, o.placed_by, s.pickup_enabled
    into v_fulfillment, v_placed_by, v_pickup
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = new.id;

  if found and v_fulfillment = 'pickup'::public.fulfillment_method
    and v_placed_by is null and not v_pickup then
    raise exception 'store pickup is unavailable' using errcode = '22023';
  end if;
  return null;
end;
$$;

revoke all on function public.enforce_store_pickup_enabled() from public, anon, authenticated;

drop trigger if exists orders_enforce_store_pickup_enabled on public.orders;
create constraint trigger orders_enforce_store_pickup_enabled
  after insert on public.orders
  deferrable initially deferred
  for each row execute function public.enforce_store_pickup_enabled();
