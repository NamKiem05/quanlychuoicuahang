-- Second fix to 202612200002. Checkout saves every online order as cash ('cash_on_pickup', 'unpaid')
-- and only then, in the same transaction, turns it into a bank transfer ('awaiting_payment'). So the
-- hold cannot be decided when the row is inserted.
--
-- Now:
--   * the hold is set by that update, when it happens in the transaction that created the order
--     (created_at = now()); a later change of payment method never hides an order the store has seen;
--   * the new-order web push runs at the end of the transaction (deferred) and skips an order that is
--     held by then, so it no longer goes out for an unpaid transfer.
begin;

create or replace function public.hold_unpaid_transfer_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.held_for_payment
    and new.payment_method = 'bank_transfer'
    and new.payment_status in ('unpaid', 'awaiting_payment')
    and new.status = 'pending'
    and new.fulfillment in ('pickup', 'delivery')
    and new.placed_by is null
    and (tg_op = 'INSERT' or new.created_at = now())
    and exists (
      select 1 from public.store_sepay_webhook_keys k
      where k.store_id = new.store_id and k.enabled
    ) then
    new.held_for_payment := true;
  elsif tg_op = 'UPDATE' and new.held_for_payment and new.payment_status = 'paid' then
    new.held_for_payment := false;
  end if;
  return new;
end;
$$;
revoke all on function public.hold_unpaid_transfer_order() from public, anon, authenticated;

drop trigger if exists orders_hold_unpaid_transfer on public.orders;
create trigger orders_hold_unpaid_transfer
  before insert or update of payment_method, payment_status on public.orders
  for each row execute function public.hold_unpaid_transfer_order();

-- The push reads the order as it stands at the end of the transaction.
create or replace function public.notify_order_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if tg_op = 'INSERT' and exists (
    select 1 from public.orders where id = new.id and held_for_payment
  ) then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'order_push_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'order_push_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('order_id', new.id, 'actor_id', (select auth.uid())),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-order-push-secret', v_secret),
    timeout_milliseconds := 8000
  );
  return null;
exception when others then
  -- A notification problem must never stop an order from being placed or paid.
  return null;
end;
$$;
revoke all on function public.notify_order_push() from public, anon, authenticated;

drop trigger if exists orders_notify_push on public.orders;
create constraint trigger orders_notify_push
  after insert on public.orders
  deferrable initially deferred
  for each row execute function public.notify_order_push();

commit;
