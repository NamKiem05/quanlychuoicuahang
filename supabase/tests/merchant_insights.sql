-- Run only on GrowDesk Test after 202612010011_merchant_insights.sql; everything is rolled back.
-- Checks every figure of get_merchant_insights on a hand-made store, and that only store members get them.
-- Order triggers (plan checks) are switched off inside this transaction to insert the sample orders.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('5b000000-0000-4000-8000-000000000001', 'insights-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('5b000000-0000-4000-8000-000000000002', 'insights-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('5c000000-0000-4000-8000-000000000001', '5b000000-0000-4000-8000-000000000001', now(), now()),
  ('5c000000-0000-4000-8000-000000000002', '5b000000-0000-4000-8000-000000000002', now(), now());

set local session_replication_role = replica;
do $$
declare
  owner uuid := '5b000000-0000-4000-8000-000000000001';
  store uuid := '5d000000-0000-4000-8000-000000000001';
  category uuid;
  rice uuid;
  noodles uuid;
  -- Two days ago at 12:00 Vietnam time: a Saturday or other weekday, read back below.
  noon timestamptz := (((now() at time zone 'Asia/Ho_Chi_Minh')::date - 2)::timestamp + interval '12 hours') at time zone 'Asia/Ho_Chi_Minh';
begin
  insert into public.business_categories (name, slug, merchandise_mode) values ('Insights test', 'insights-test-' || left(replace(gen_random_uuid()::text, '-', ''), 10), 'food') returning id into category;
  insert into public.stores (id, created_by, billing_owner_id, name, slug, status, accepts_orders, business_category_id)
    values (store, owner, owner, 'Insights test', 'insights-test-' || left(replace(gen_random_uuid()::text, '-', ''), 10), 'active', true, category);
  insert into public.store_members (store_id, user_id, role) values (store, owner, 'owner') on conflict do nothing;
  insert into public.products (store_id, name, slug, price_vnd, status, created_at) values (store, 'Cơm gà', 'com-ga', 50000, 'active', now() - interval '60 days') returning id into rice;
  insert into public.products (store_id, name, slug, price_vnd, status, created_at) values (store, 'Bún bò', 'bun-bo', 55000, 'active', now() - interval '60 days') returning id into noodles;

  -- Before the span: customer B's first order (makes B a returning customer).
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, status, payment_status, subtotal_vnd, total_vnd, created_at)
    values ('5e000000-0000-4000-8000-000000000000', store, 'INS-OLD', 'Khách B', '0900 000 002', 'completed', 'paid', 50000, 50000, now() - interval '40 days');
  -- In the span: A delivery + bank transfer, completed after 30 min, confirmed after 10 min; A is new.
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, payment_confirmed_at, subtotal_vnd, total_vnd, created_at)
    values ('5e000000-0000-4000-8000-000000000001', store, 'INS-A', 'Khách A', '0900000001', 'delivery', 'bank_transfer', 'completed', 'paid', noon, 100000, 100000, noon);
  insert into public.order_items (order_id, store_id, product_id, product_name_snapshot, unit_price_snapshot_vnd, quantity)
    values ('5e000000-0000-4000-8000-000000000001', store, rice, 'Cơm gà', 50000, 2);
  insert into public.store_order_events (store_id, order_id, event_type, old_value, new_value, created_at)
    values (store, '5e000000-0000-4000-8000-000000000001', 'status', 'pending', 'confirmed', noon + interval '10 minutes'),
      (store, '5e000000-0000-4000-8000-000000000001', 'status', 'out_for_delivery', 'completed', noon + interval '30 minutes');
  -- B pickup + cash with a promotion (55 000 − 5 000), completed after 20 min.
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, payment_confirmed_at, subtotal_vnd, discount_vnd, promotion_code, total_vnd, created_at)
    values ('5e000000-0000-4000-8000-000000000002', store, 'INS-B', 'Khách B', '0900000002', 'pickup', 'cash_on_pickup', 'completed', 'paid', noon, 55000, 5000, 'GIAM5K', 50000, noon);
  insert into public.store_order_events (store_id, order_id, event_type, old_value, new_value, created_at)
    values (store, '5e000000-0000-4000-8000-000000000002', 'status', 'ready', 'completed', noon + interval '20 minutes');
  -- C cancelled: "Hết món".
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, status, subtotal_vnd, total_vnd, created_at, store_cancel_reason)
    values ('5e000000-0000-4000-8000-000000000003', store, 'INS-C', 'Khách C', '0900000003', 'cancelled', 30000, 30000, noon, 'Hết món');
end $$;
reset session_replication_role;

-- 1. The owner gets every figure.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5b000000-0000-4000-8000-000000000001","session_id":"5c000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  data jsonb := public.get_merchant_insights('5d000000-0000-4000-8000-000000000001');
  noon_weekday int := extract(isodow from ((now() at time zone 'Asia/Ho_Chi_Minh')::date - 2))::int;
begin
  if data is null then raise exception '1: owner got null'; end if;
  if (data ->> 'days')::int <> 30 or (data ->> 'orders')::int <> 3 or (data ->> 'sold_orders')::int <> 2 or (data ->> 'paid_orders')::int <> 2 then
    raise exception '1: counts %', data;
  end if;
  if (data ->> 'paid_revenue_vnd')::bigint <> 150000 or (data ->> 'average_order_vnd')::numeric <> 75000 then raise exception '1: revenue/average %', data; end if;
  if (data ->> 'cancelled_orders')::int <> 1 or data -> 'cancellation_reasons' <> '[{"reason":"Hết món","orders":1}]'::jsonb then raise exception '1: cancellations %', data -> 'cancellation_reasons'; end if;
  if data -> 'busy_hours' <> jsonb_build_array(jsonb_build_object('weekday', noon_weekday, 'hour', 12, 'orders', 3)) then raise exception '1: busy hours %', data -> 'busy_hours'; end if;
  if data -> 'fulfillment' <> '{"delivery":1,"pickup":1}'::jsonb or data -> 'payment' <> '{"bank_transfer":1,"cash_on_pickup":1}'::jsonb then
    raise exception '1: mix % %', data -> 'fulfillment', data -> 'payment';
  end if;
  if (data ->> 'confirm_minutes_median')::numeric <> 10 or (data ->> 'complete_minutes_median')::numeric <> 25 then raise exception '1: times %', data; end if;
  if (data ->> 'customers')::int <> 2 or (data ->> 'new_customers')::int <> 1 or (data ->> 'returning_customers')::int <> 1 then raise exception '1: customers %', data; end if;
  if data -> 'slow_products' <> '["Bún bò"]'::jsonb then raise exception '1: slow products %', data -> 'slow_products'; end if;
  if (data ->> 'promotion_orders')::int <> 1 or (data ->> 'promotion_discount_vnd')::bigint <> 5000 or (data ->> 'promotion_revenue_vnd')::bigint <> 50000 then
    raise exception '1: promotions %', data;
  end if;
  if (public.get_merchant_insights('5d000000-0000-4000-8000-000000000001', 1000) ->> 'days')::int <> 90 then raise exception '1: span not capped at 90'; end if;
end $$;
reset role;

-- 2. Someone who is not a member of the store gets nothing.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5b000000-0000-4000-8000-000000000002","session_id":"5c000000-0000-4000-8000-000000000002"}', true);
do $$
begin
  if public.get_merchant_insights('5d000000-0000-4000-8000-000000000001') is not null then raise exception '2: non-member read the insights'; end if;
end $$;
reset role;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'merchant_insights: all checks passed' as result;
rollback;
