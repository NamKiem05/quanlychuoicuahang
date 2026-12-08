-- Cancelling an online food order as a guest (decided 2026-12-08):
--   * while the store has not confirmed it (status 'pending') the guest cancels it at once, no approval;
--   * once the store has confirmed it, the guest can no longer cancel or ask to: they call the store, and the
--     store cancels it from its dashboard. Requests already open stay for the store to decide.
-- Dine-in orders and retail stores are not covered.
--
-- A guest cancellation does what a store cancellation does (dish stock comes back) and records who
-- cancelled and why (orders.customer_cancelled_at, customer_cancel_reason). A paid bank transfer then
-- shows up as a refund to make, through the existing refund flow.
begin;

alter table public.orders
  add column if not exists customer_cancelled_at timestamptz,
  add column if not exists customer_cancel_reason text;
alter table public.orders drop constraint if exists orders_customer_cancel_reason_length_check;
alter table public.orders add constraint orders_customer_cancel_reason_length_check
  check (customer_cancel_reason is null or char_length(customer_cancel_reason) between 5 and 500);

-- Puts dish stock back for a cancelled order (same as store_update_order_status_base does on cancel).
create or replace function public.restore_order_stock(requested_store_id uuid, requested_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_item record;
begin
  for v_item in
    select oi.product_id, sum(oi.quantity) as quantity from public.order_items as oi
    where oi.order_id = requested_order_id and oi.store_id = requested_store_id
      and oi.product_id is not null and oi.variant_id is null
    group by oi.product_id order by oi.product_id
  loop
    update public.products
    set stock_quantity = least(2147483647::bigint, stock_quantity::bigint + v_item.quantity)::integer
    where id = v_item.product_id and store_id = requested_store_id and stock_quantity is not null;
  end loop;
  for v_item in
    select oi.variant_id, sum(oi.quantity) as quantity from public.order_items as oi
    where oi.order_id = requested_order_id and oi.store_id = requested_store_id and oi.variant_id is not null
    group by oi.variant_id order by oi.variant_id
  loop
    update public.product_variant_drafts set stock_quantity = stock_quantity + v_item.quantity
    where id = v_item.variant_id and store_id = requested_store_id;
  end loop;
end;
$$;
revoke all on function public.restore_order_stock(uuid, uuid) from public, anon, authenticated;

-- The guest cancels the order now. Proven like every guest action: order code + the phone it was placed with.
-- Errors: 'order not found', 'invalid cancellation reason', 'cancellation unavailable' (the store has
-- confirmed it already, it is closed, or it is a dine-in order).
create or replace function public.guest_cancel_order(requested_public_code text, requested_customer_phone text, requested_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_reason text := btrim(coalesce(requested_reason, ''));
  v_now timestamptz := now();
begin
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'invalid cancellation reason' using errcode = '22023';
  end if;

  select * into v_order from public.orders as o
  where o.public_code = upper(btrim(coalesce(requested_public_code, '')))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
  for update;
  if not found or exists (
    select 1 from public.stores s join public.business_categories c on c.id = s.business_category_id
    where s.id = v_order.store_id and c.merchandise_mode = 'retail'
  ) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if v_order.fulfillment = 'dine_in' or v_order.status <> 'pending' then
    raise exception 'cancellation unavailable' using errcode = '22023';
  end if;

  perform public.restore_order_stock(v_order.store_id, v_order.id);
  update public.orders
  set status = 'cancelled',
      customer_cancelled_at = v_now,
      customer_cancel_reason = v_reason,
      -- An open request is settled by the cancellation itself.
      cancellation_request_status = case when cancellation_request_status = 'pending' then 'approved' else cancellation_request_status end,
      cancellation_decided_at = case when cancellation_request_status = 'pending' then v_now else cancellation_decided_at end
  where id = v_order.id;

  return jsonb_build_object('status', 'cancelled', 'cancelled_at', v_now, 'reason', v_reason);
end;
$$;
revoke all on function public.guest_cancel_order(text, text, text) from public;
grant execute on function public.guest_cancel_order(text, text, text) to anon, authenticated;

-- Cancellation requests: no longer once the store has confirmed the order (the guest calls the store instead).
-- A pending order is cancelled with guest_cancel_order; a request on it is still accepted for older pages.
create or replace function public.request_guest_order_cancellation(requested_public_code text, requested_customer_phone text, requested_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_reason text := btrim(coalesce(requested_reason, ''));
  v_requested_at timestamptz;
begin
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'invalid cancellation reason' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders as o
  where o.public_code = upper(btrim(coalesce(requested_public_code, '')))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') =
      regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
  for update;

  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.stores s join public.business_categories c on c.id = s.business_category_id
    where s.id = v_order.store_id and c.merchandise_mode = 'retail'
  ) and (auth.uid() is null or v_order.customer_user_id is distinct from auth.uid()) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'cancellation unavailable' using errcode = '22023';
  end if;

  if v_order.cancellation_request_status = 'pending' then
    return jsonb_build_object(
      'status', 'pending',
      'reason', v_order.cancellation_request_reason,
      'requested_at', v_order.cancellation_requested_at
    );
  end if;

  if v_order.cancellation_request_status <> 'none' then
    raise exception 'cancellation request already decided' using errcode = '22023';
  end if;

  v_requested_at := now();
  update public.orders
  set cancellation_request_status = 'pending',
      cancellation_request_reason = v_reason,
      cancellation_requested_at = v_requested_at,
      cancellation_decided_at = null
  where id = v_order.id;

  return jsonb_build_object(
    'status', 'pending',
    'reason', v_reason,
    'requested_at', v_requested_at
  );
end;
$$;

-- The guest page needs to know that the guest cancelled the order, and why.
create or replace function public.track_guest_order(
  requested_public_code text,
  requested_customer_phone text
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'public_code', o.public_code,
    'customer_name', o.customer_name,
    'customer_phone', o.customer_phone,
    'status', o.status,
    'store_name', s.name,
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
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'order_item_id', oi.id,
        'name', oi.product_name_snapshot,
        'quantity', oi.quantity,
        'unit_price_vnd', oi.unit_price_snapshot_vnd,
        'review_status', r.status,
        'image_url', p.image_url
      ) order by oi.created_at)
      from public.order_items as oi
      left join public.reviews as r on r.order_item_id = oi.id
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
