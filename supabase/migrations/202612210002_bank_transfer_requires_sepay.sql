-- Customers may pay by QR bank transfer only once the store's SePay connection is live
-- (SePay has delivered a valid webhook), so every transfer is confirmed automatically.

-- Public: tells the storefront and the app whether to offer the QR option. Reveals only a boolean.
create or replace function public.store_bank_transfer_available(target_store uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_payment_methods m
    join public.store_sepay_webhook_keys k on k.store_id = m.store_id
    where m.store_id = target_store and m.is_enabled and k.enabled
  );
$$;

revoke all on function public.store_bank_transfer_available(uuid) from public, anon, authenticated;
grant execute on function public.store_bank_transfer_available(uuid) to anon, authenticated;

-- Checkout inserts the order and sets its payment later in the same transaction, so the
-- check runs at commit on the order as it ends up. Staff orders (placed_by set) are not limited.
create or replace function public.enforce_bank_transfer_requires_sepay()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_method public.payment_method;
  v_placed_by uuid;
  v_store uuid;
begin
  select o.payment_method, o.placed_by, o.store_id
    into v_method, v_placed_by, v_store
  from public.orders o
  where o.id = new.id;

  if found and v_method = 'bank_transfer'::public.payment_method
    and v_placed_by is null
    and not exists (
      select 1 from public.store_sepay_webhook_keys k
      where k.store_id = v_store and k.enabled
    ) then
    raise exception 'bank transfer is not enabled for this store' using errcode = '22023';
  end if;
  return null;
end;
$$;

revoke all on function public.enforce_bank_transfer_requires_sepay() from public, anon, authenticated;

drop trigger if exists orders_enforce_bank_transfer_requires_sepay on public.orders;
create constraint trigger orders_enforce_bank_transfer_requires_sepay
  after insert on public.orders
  deferrable initially deferred
  for each row execute function public.enforce_bank_transfer_requires_sepay();
