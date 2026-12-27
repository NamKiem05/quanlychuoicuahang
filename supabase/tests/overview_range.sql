-- Run only on GrowDesk Test after 202612270003 (overview range); everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/overview_range.sql
-- Checks: the dashboard figures of a period (last 7 days) and of the 7 days before it; cancelled orders
-- bring no money and no customer; "new" customers; order states; top dishes; cash split; insights;
-- a bad or too long period is refused; another store's owner gets nothing and anon cannot call.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('6d000000-0000-4000-8000-000000000001', 'or-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('6d000000-0000-4000-8000-000000000002', 'or-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at)
  select ('6e000000-0000-4000-8000-00000000000' || n)::uuid, ('6d000000-0000-4000-8000-00000000000' || n)::uuid, now(), now()
  from generate_series(1, 2) n;

do $$
declare
  category uuid;
  slug text := 'or-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  store uuid := '6f000000-0000-4000-8000-000000000001';
  other_store uuid := '6f000000-0000-4000-8000-000000000002';
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  at_day timestamptz;
begin
  if has_function_privilege('anon', 'public.get_merchant_overview_range(uuid, date, date)', 'execute') then raise exception 'anon reads overview'; end if;
  if has_function_privilege('anon', 'public.get_merchant_insights_range(uuid, date, date)', 'execute') then raise exception 'anon reads insights'; end if;
  if has_function_privilege('anon', 'public.get_merchant_payment_split_range(uuid, date, date)', 'execute') then raise exception 'anon reads split'; end if;

  insert into public.business_categories(name, slug, merchandise_mode) values ('OR ' || slug, slug, 'food') returning id into category;
  insert into public.stores(id, created_by, name, slug, status, accepts_orders, business_category_id) values
    (store, '6d000000-0000-4000-8000-000000000001', 'OR', slug, 'active', true, category),
    (other_store, '6d000000-0000-4000-8000-000000000002', 'OR other', slug || '-o', 'active', true, category);
  insert into public.store_members(store_id, user_id, role) values
    (store, '6d000000-0000-4000-8000-000000000001', 'owner'), (other_store, '6d000000-0000-4000-8000-000000000002', 'owner')
    on conflict do nothing;

  -- Yesterday 10:00: completed, paid by transfer; the customer first ordered 10 days ago.
  at_day := ((today - 1)::timestamp + interval '10 hours') at time zone 'Asia/Ho_Chi_Minh';
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, subtotal_vnd, total_vnd, created_at, payment_confirmed_at) values
    ('70000000-0000-4000-8000-000000000001', store, 'OR-1', 'Khách A', '0901 000 001', 'pickup', 'bank_transfer', 'completed', 'paid', 100000, 100000, at_day, at_day),
    ('70000000-0000-4000-8000-000000000002', store, 'OR-2', 'Khách B', '0901 000 002', 'pickup', 'cash_on_pickup', 'cancelled', 'unpaid', 40000, 40000, at_day, null),
    ('70000000-0000-4000-8000-000000000003', store, 'OR-3', 'Khách C', '0901000003', 'pickup', 'cash_on_pickup', 'pending', 'unpaid', 30000, 30000, now(), null),
    ('70000000-0000-4000-8000-000000000004', store, 'OR-4', 'Khách A', '0901000001', 'pickup', 'cash_on_pickup', 'completed', 'paid', 50000, 50000,
      ((today - 10)::timestamp + interval '9 hours') at time zone 'Asia/Ho_Chi_Minh', ((today - 10)::timestamp + interval '9 hours') at time zone 'Asia/Ho_Chi_Minh'),
    ('70000000-0000-4000-8000-000000000005', other_store, 'OR-5', 'Khách X', '0909000009', 'pickup', 'cash_on_pickup', 'completed', 'paid', 70000, 70000, at_day, at_day);
  insert into public.order_items (order_id, store_id, product_id, product_name_snapshot, unit_price_snapshot_vnd, quantity) values
    ('70000000-0000-4000-8000-000000000001', store, null, 'Phở bò', 50000, 2),
    ('70000000-0000-4000-8000-000000000002', store, null, 'Bún chả', 40000, 1),
    ('70000000-0000-4000-8000-000000000003', store, null, 'Trà đá', 30000, 1),
    ('70000000-0000-4000-8000-000000000004', store, null, 'Phở bò', 50000, 1);
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"6d000000-0000-4000-8000-000000000001","session_id":"6e000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  store uuid := '6f000000-0000-4000-8000-000000000001';
  v jsonb;
begin
  v := public.get_merchant_overview_range(store, today - 6, today);
  if v is null then raise exception 'owner gets nothing'; end if;
  if (v->>'days')::int <> 7 then raise exception 'days %', v->>'days'; end if;
  if v->'current' <> '{"orders":3,"completed_orders":1,"customers":2,"new_customers":1,"items_sold":3}'::jsonb then raise exception 'current %', v->'current'; end if;
  if v->'previous' <> '{"orders":1,"completed_orders":1,"customers":1,"new_customers":1,"items_sold":1}'::jsonb then raise exception 'previous %', v->'previous'; end if;
  if v->'statuses' <> '{"delivering":0,"completed":1,"pending":1,"cancelled":1}'::jsonb then raise exception 'statuses %', v->'statuses'; end if;
  if jsonb_array_length(v->'daily_orders') <> 7 or (v->'daily_orders'->5->>'total')::int <> 2 or (v->'daily_orders'->6->>'total')::int <> 1 then raise exception 'daily %', v->'daily_orders'; end if;
  if v->'top_revenue_products' <> '[{"product_name":"Phở bò","quantity":2,"revenue":100000}]'::jsonb then raise exception 'top products %', v->'top_revenue_products'; end if;
  if jsonb_array_length(v->'top_customers') <> 3 or v->'top_customers'->0->>'order_count' <> '1' then raise exception 'top customers %', v->'top_customers'; end if;

  -- Only yesterday: the order of 10 days ago is outside both the period and the day before it.
  v := public.get_merchant_overview_range(store, today - 1, today - 1);
  if v->'current'->>'orders' <> '2' or v->'previous'->>'orders' <> '0' then raise exception 'one day %', v; end if;

  v := public.get_merchant_payment_split_range(store, today - 6, today);
  if v->'transfer' <> '{"orders":1,"amount":100000}'::jsonb or v->'cash'->>'amount' <> '0' then raise exception 'split %', v; end if;
  v := public.get_merchant_payment_split_range(store, today - 13, today - 7);
  if v->'cash' <> '{"orders":1,"amount":50000}'::jsonb then raise exception 'split before %', v; end if;

  v := public.get_merchant_insights_range(store, today - 6, today);
  if v->>'orders' <> '3' or v->>'cancelled_orders' <> '1' or v->>'paid_orders' <> '1' or v->>'paid_revenue_vnd' <> '100000'
    or v->>'customers' <> '2' or v->>'new_customers' <> '1' or v->>'returning_customers' <> '1' or v->>'days' <> '7' then raise exception 'insights %', v; end if;

  begin
    perform public.get_merchant_overview_range(store, today, today - 1);
    raise exception 'reversed period accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.get_merchant_insights_range(store, today - 366, today);
    raise exception '367 days accepted';
  exception when invalid_parameter_value then null;
  end;
  if public.get_merchant_overview_range(store, today - 365, today) is null then raise exception '366 days refused'; end if;
end $$;

-- Another store's owner.
select set_config('request.jwt.claims', '{"sub":"6d000000-0000-4000-8000-000000000002","session_id":"6e000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  store uuid := '6f000000-0000-4000-8000-000000000001';
begin
  if public.get_merchant_overview_range(store, today - 6, today) is not null then raise exception 'other owner reads overview'; end if;
  if public.get_merchant_insights_range(store, today - 6, today) is not null then raise exception 'other owner reads insights'; end if;
  if public.get_merchant_payment_split_range(store, today - 6, today) is not null then raise exception 'other owner reads split'; end if;
  if public.get_merchant_overview_range('6f000000-0000-4000-8000-000000000002', today - 6, today)->'current'->>'orders' <> '1' then raise exception 'own store'; end if;
end $$;

reset role;
select 'overview_range ok' as result;
rollback;
