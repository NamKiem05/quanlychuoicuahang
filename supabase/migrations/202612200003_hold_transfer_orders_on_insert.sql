-- Fix to 202612200002: checkout saves a transfer order as 'unpaid' and only then, in the same call,
-- marks it 'awaiting_payment'. The hold was decided on the insert alone, so it never applied (and
-- deciding it on that update would be too late: the new-order push and realtime insert go out first).
--
-- The hold is now decided by the payment method when the order is saved: an online bank-transfer
-- order at a store with SePay on is held until it is paid. Nothing else changes.
begin;

create or replace function public.hold_unpaid_transfer_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.held_for_payment := new.payment_method = 'bank_transfer'
      and new.payment_status in ('unpaid', 'awaiting_payment')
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

-- Unpaid after 15 minutes: also covers a held order left 'unpaid' (never reached 'awaiting_payment').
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
      and payment_status <> 'paid'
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

commit;
