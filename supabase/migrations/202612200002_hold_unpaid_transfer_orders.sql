-- Online bank-transfer orders reach the store only once the money has arrived (decided 2026-12-20).
--
-- When a customer picks "Chuyển khoản QR" the order is saved and the QR shown at once, but the store
-- does not see it, nor get a notification, until SePay reports the transfer. Then it arrives like a new
-- order. An order still unpaid after 15 minutes is cancelled and its stock put back.
--
-- Only where payment can be seen: online orders (pickup or delivery, placed by the customer) at a store
-- whose SePay webhook is switched on. Without SePay nobody but the store can tell that the money came,
-- so those orders still go to the store at once, as before.
--
-- Mechanism: orders.held_for_payment, set when the order is saved and cleared when it is paid (or when
-- SePay sees a transfer that does not match, so the store can sort it out). While it is set, store
-- members cannot read the order (one restrictive policy covers every dashboard page and realtime), and
-- the new-order web push waits. Orders that existed before this migration are never held.
begin;

alter table public.orders
  add column if not exists held_for_payment boolean not null default false;

-- Expiry sweep looks only at held orders.
create index if not exists orders_held_for_payment_idx
  on public.orders (created_at) where held_for_payment;

-- Set the hold when the order is saved; clear it once the order is paid.
create or replace function public.hold_unpaid_transfer_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.held_for_payment := new.payment_method = 'bank_transfer'
      and new.payment_status = 'awaiting_payment'
      and new.status = 'pending'
      and new.fulfillment in ('pickup', 'delivery')
      and new.placed_by is null
      and exists (
        select 1 from public.store_sepay_webhook_keys k
        where k.store_id = new.store_id and k.enabled
      );
  elsif new.held_for_payment and new.payment_status = 'paid' then
    new.held_for_payment := false;
  end if;
  return new;
end;
$$;
revoke all on function public.hold_unpaid_transfer_order() from public, anon, authenticated;

drop trigger if exists orders_hold_unpaid_transfer on public.orders;
create trigger orders_hold_unpaid_transfer
  before insert or update of payment_status on public.orders
  for each row execute function public.hold_unpaid_transfer_order();

-- Store members do not read a held order. Customers, platform staff and the functions that run as
-- definer (checkout, tracking, SePay) are not store members of it and are not affected.
drop policy if exists orders_hide_unpaid_transfer on public.orders;
create policy orders_hide_unpaid_transfer on public.orders
  as restrictive
  for select
  to authenticated
  using (
    not held_for_payment
    or not (store_id = any ((select public.my_order_scope_stores('member'))::uuid[]))
  );

-- The new-order web push: not for a held order when it is saved, but when its hold is lifted.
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
  if tg_op = 'INSERT' and new.held_for_payment then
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

drop trigger if exists orders_notify_push_released on public.orders;
create trigger orders_notify_push_released
  after update of held_for_payment on public.orders
  for each row
  when (old.held_for_payment and not new.held_for_payment and new.status = 'pending')
  execute function public.notify_order_push();

-- SePay: as before, plus a held order whose transfer does not match (amount, account, or paid after
-- it was cancelled) is shown to the store, which then settles it by hand.
create or replace function public.process_sepay_bank_transfer(
  requested_store_id uuid,
  requested_transaction_id text,
  requested_account_number text,
  requested_amount_vnd bigint,
  requested_transfer_content text,
  requested_payment_reference text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_order public.orders%rowtype;
  v_result text := 'unmatched';
begin
  if requested_store_id is null
    or length(trim(coalesce(requested_transaction_id, ''))) not between 1 and 120
    or length(trim(coalesce(requested_account_number, ''))) not between 1 and 30
    or requested_amount_vnd is null or requested_amount_vnd <= 0
    or length(trim(coalesce(requested_payment_reference, ''))) not between 1 and 80 then
    raise exception 'invalid bank transfer event' using errcode = '22023';
  end if;

  insert into public.bank_transfer_webhook_events (
    provider, provider_transaction_id, store_id, payment_reference,
    account_number, amount_vnd, transfer_content, result
  ) values (
    'sepay', trim(requested_transaction_id), requested_store_id,
    upper(trim(requested_payment_reference)), trim(requested_account_number),
    requested_amount_vnd, left(coalesce(requested_transfer_content, ''), 500), 'unmatched'
  )
  on conflict (provider, provider_transaction_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return 'duplicate';
  end if;

  select * into v_order
  from public.orders
  where store_id = requested_store_id
    and payment_reference = upper(trim(requested_payment_reference))
    and payment_method = 'bank_transfer'
  for update;

  if not found then
    return v_result;
  end if;

  if v_order.payment_account_number <> trim(requested_account_number) then
    v_result := 'account_mismatch';
  elsif v_order.total_vnd <> requested_amount_vnd then
    v_result := 'amount_mismatch';
  elsif v_order.status in ('cancelled', 'rejected') then
    v_result := 'closed_order';
  elsif v_order.payment_status = 'paid' then
    v_result := 'already_paid';
  elsif v_order.payment_status <> 'awaiting_payment' then
    v_result := 'unmatched';
  else
    v_result := 'confirmed';
    -- The hold is lifted by orders_hold_unpaid_transfer.
    update public.orders
    set payment_status = 'paid',
        payment_confirmed_at = now(),
        payment_confirmed_by = null,
        payment_confirmation_source = 'sepay'
    where id = v_order.id;
  end if;

  if v_result in ('account_mismatch', 'amount_mismatch', 'closed_order') and v_order.held_for_payment then
    update public.orders set held_for_payment = false where id = v_order.id;
  end if;

  update public.bank_transfer_webhook_events
  set order_id = v_order.id,
      result = v_result
  where id = v_event_id;

  return v_result;
end;
$$;
revoke all on function public.process_sepay_bank_transfer(uuid, text, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.process_sepay_bank_transfer(uuid, text, text, bigint, text, text) to service_role;

-- Held orders left unpaid for 15 minutes are cancelled and their stock put back, as a guest
-- cancellation does. They stay held, so the store never sees them.
create or replace function public.expire_unpaid_transfer_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_count integer := 0;
begin
  for v_order in
    select id, store_id from public.orders
    where held_for_payment
      and status = 'pending'
      and payment_status = 'awaiting_payment'
      and created_at < now() - interval '15 minutes'
    order by created_at
    limit 500
    for update skip locked
  loop
    perform public.restore_order_stock(v_order.store_id, v_order.id);
    update public.orders set status = 'cancelled' where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.expire_unpaid_transfer_orders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'growdesk-expire-unpaid-transfers') then
    perform cron.unschedule('growdesk-expire-unpaid-transfers');
  end if;
  perform cron.schedule('growdesk-expire-unpaid-transfers', '* * * * *',
    'select public.expire_unpaid_transfer_orders()');
end;
$$;

commit;
