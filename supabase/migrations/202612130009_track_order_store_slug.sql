-- The store's "Đơn hàng" page matched an order to the store by its name (store_name), which is not
-- unique: two stores with the same name would show each other's orders there (only for a guest who
-- has the code and phone). track_guest_order now also returns the store slug, which is unique, and
-- the page compares that. Body otherwise unchanged from prod; grants are kept by create or replace.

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
