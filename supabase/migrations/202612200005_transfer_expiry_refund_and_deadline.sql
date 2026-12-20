-- Follow-up to 202612200002-0004 (held bank-transfer orders).
--
-- 1. Money that arrives after the order was cancelled or rejected (for instance a held order that
--    expired after 15 minutes) now marks the order paid. A cancelled order that is paid by transfer is
--    what the store's refund list shows ("Đơn đã hủy cần hoàn tiền"), so the money is no longer left
--    unnoticed. Only when the transfer matches the order (same account and amount), as before.
--    Points and settlement only count completed orders, so this adds neither.
-- 2. An order cancelled for not being paid in time records when (orders.payment_expired_at), and order
--    tracking returns it, plus the deadline of a held order (payment_due_at), so the app can show a
--    countdown and say why the order was cancelled.
begin;

alter table public.orders add column if not exists payment_expired_at timestamptz;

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
    update public.orders
    set status = 'cancelled',
        payment_expired_at = now()
    where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.expire_unpaid_transfer_orders() from public, anon, authenticated;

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
    -- The money came anyway: record it, so the order shows up as a refund to make.
    if v_order.payment_status = 'awaiting_payment' then
      update public.orders
      set payment_status = 'paid',
          payment_confirmed_at = now(),
          payment_confirmed_by = null,
          payment_confirmation_source = 'sepay'
      where id = v_order.id;
    end if;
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

  -- A held order whose transfer the store must look at is shown to it.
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

-- Order tracking: unchanged from 202612130009, plus payment_due_at and payment_expired_at.
create or replace function public.track_guest_order(requested_public_code text, requested_customer_phone text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  select jsonb_build_object(
    'public_code', o.public_code,
    'customer_name', o.customer_name,
    'customer_phone', o.customer_phone,
    'status', o.status,
    'store_name', s.name,
    'store_slug', s.slug,
    'created_at', o.created_at,
    'total_vnd', o.total_vnd,
    'promotion_code', o.promotion_code,
    'discount_vnd', o.discount_vnd,
    'fulfillment', o.fulfillment,
    'estimated_ready_at', o.estimated_ready_at,
    'delivery_address', o.delivery_address,
    'delivery_distance_m', o.delivery_distance_m,
    'delivery_fee_vnd', o.delivery_fee_vnd,
    'payment_method', o.payment_method,
    'payment_status', o.payment_status,
    'payment_reference', o.payment_reference,
    'payment_bank_code', o.payment_bank_code,
    'payment_bank_name', o.payment_bank_name,
    'payment_account_number', o.payment_account_number,
    'payment_account_name', o.payment_account_name,
    -- A held transfer order is cancelled at this time if unpaid (expire_unpaid_transfer_orders).
    'payment_due_at', case when o.held_for_payment and o.status = 'pending' and o.payment_status <> 'paid'
      then o.created_at + interval '15 minutes' end,
    'payment_expired_at', o.payment_expired_at,
    'refund_amount_vnd', o.refund_amount_vnd,
    'refunded_at', o.refunded_at,
    'cancellation_request_status', o.cancellation_request_status,
    'cancellation_request_reason', o.cancellation_request_reason,
    'cancellation_requested_at', o.cancellation_requested_at,
    'cancellation_decided_at', o.cancellation_decided_at,
    'customer_cancelled_at', o.customer_cancelled_at,
    'customer_cancel_reason', o.customer_cancel_reason,
    'status_times', coalesce((
      select jsonb_object_agg(e.new_value, e.reached_at)
      from (
        select ev.new_value, min(ev.created_at) as reached_at
        from public.store_order_events as ev
        where ev.order_id = o.id and ev.store_id = o.store_id and ev.event_type = 'status' and ev.new_value is not null
        group by ev.new_value
      ) as e
    ), '{}'::jsonb),
    'review', (
      select jsonb_build_object(
        'rating', r.rating,
        'body', r.body,
        'status', r.status,
        'owner_reply', r.owner_reply
      )
      from public.reviews as r
      where r.order_id = o.id
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'order_item_id', oi.id,
        'name', oi.product_name_snapshot,
        'quantity', oi.quantity,
        'unit_price_vnd', oi.unit_price_snapshot_vnd,
        'image_url', p.image_url
      ) order by oi.created_at)
      from public.order_items as oi
      left join public.products as p on p.id = oi.product_id and p.store_id = oi.store_id
      where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders as o
  join public.stores as s on s.id = o.store_id
  where (not exists (
    select 1 from public.business_categories c
    where c.id = s.business_category_id and c.merchandise_mode = 'retail'
  ) or (auth.uid() is not null and o.customer_user_id = auth.uid()))
    and o.public_code = upper(trim(coalesce(requested_public_code, '')))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') =
      regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
  limit 1;
$$;

commit;
