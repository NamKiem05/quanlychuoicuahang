-- Drop the "món bạn thấy ngon" picks (migration 202612090010). The user decided on 2026-12-09
-- that an order review is about the whole meal: a late delivery that upsets the guest makes the
-- food not tasty either, so dish stars come from the order rating alone (migration 202612090011).

-- Guest review of a completed order: rating and optional comment, published at once.
drop function if exists public.create_guest_review(text, text, integer, text, uuid[]);

create or replace function public.create_guest_review(
  requested_public_code text,
  requested_customer_phone text,
  requested_rating integer,
  requested_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_store_id uuid;
  v_customer_name text;
  v_body text;
  v_review_id uuid;
begin
  if requested_public_code is null or length(trim(requested_public_code)) not between 1 and 40
    or requested_rating is null or requested_rating not between 1 and 5 then
    raise exception 'invalid review' using errcode = '22023';
  end if;

  v_body := trim(coalesce(requested_body, ''));
  if length(v_body) > 1000 then
    raise exception 'review is too long' using errcode = '22023';
  end if;

  select o.id, o.store_id, o.customer_name
    into v_order_id, v_store_id, v_customer_name
  from public.orders as o
  where o.public_code = upper(trim(requested_public_code))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') =
      regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g')
    and o.status = 'completed'
  for update;

  if not found then
    raise exception 'completed order not found' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.reviews where order_id = v_order_id) then
    raise exception 'order already reviewed' using errcode = '23505';
  end if;

  insert into public.reviews (store_id, order_id, display_name, rating, body, status)
  values (v_store_id, v_order_id, v_customer_name, requested_rating, v_body, 'published')
  returning id into v_review_id;

  return jsonb_build_object('id', v_review_id, 'status', 'published');
end;
$$;

revoke all on function public.create_guest_review(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.create_guest_review(text, text, integer, text) to anon, authenticated;

-- The guest order page gets the order's review (rating, comment, the store's reply).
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

drop table if exists public.review_liked_items;
