-- Run only on GrowDesk Test after 202612270004 (merchant tasks); everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/merchant_tasks.sql
-- Checks: task counts match get_merchant_overview for the same store; a store without orders says so;
-- another store's owner and anon get nothing.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('71000000-0000-4000-8000-000000000001', 'mt-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('71000000-0000-4000-8000-000000000002', 'mt-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at)
  select ('72000000-0000-4000-8000-00000000000' || n)::uuid, ('71000000-0000-4000-8000-00000000000' || n)::uuid, now(), now()
  from generate_series(1, 2) n;

do $$
declare
  category uuid;
  slug text := 'mt-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  store uuid := '73000000-0000-4000-8000-000000000001';
  other_store uuid := '73000000-0000-4000-8000-000000000002';
begin
  if has_function_privilege('anon', 'public.get_merchant_tasks(uuid)', 'execute') then raise exception 'anon reads tasks'; end if;

  insert into public.business_categories(name, slug, merchandise_mode) values ('MT ' || slug, slug, 'food') returning id into category;
  insert into public.stores(id, created_by, name, slug, status, accepts_orders, business_category_id) values
    (store, '71000000-0000-4000-8000-000000000001', 'MT', slug, 'active', true, category),
    (other_store, '71000000-0000-4000-8000-000000000002', 'MT other', slug || '-o', 'active', true, category);
  insert into public.store_members(store_id, user_id, role) values
    (store, '71000000-0000-4000-8000-000000000001', 'owner'), (other_store, '71000000-0000-4000-8000-000000000002', 'owner')
    on conflict do nothing;
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, subtotal_vnd, total_vnd) values
    ('74000000-0000-4000-8000-000000000001', store, 'MT-1', 'A', '0901000001', 'pickup', 'cash_on_pickup', 'pending', 'unpaid', 10000, 10000),
    ('74000000-0000-4000-8000-000000000002', store, 'MT-2', 'B', '0901000002', 'pickup', 'cash_on_pickup', 'pending', 'unpaid', 10000, 10000),
    ('74000000-0000-4000-8000-000000000003', store, 'MT-3', 'C', '0901000003', 'pickup', 'cash_on_pickup', 'preparing', 'unpaid', 10000, 10000),
    ('74000000-0000-4000-8000-000000000004', store, 'MT-4', 'D', '0901000004', 'pickup', 'cash_on_pickup', 'ready', 'unpaid', 10000, 10000),
    ('74000000-0000-4000-8000-000000000005', store, 'MT-5', 'E', '0901000005', 'pickup', 'cash_on_pickup', 'completed', 'paid', 10000, 10000),
    ('74000000-0000-4000-8000-000000000006', store, 'MT-6', 'F', '0901000006', 'pickup', 'cash_on_pickup', 'cancelled', 'unpaid', 10000, 10000);
end $$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"71000000-0000-4000-8000-000000000001","session_id":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
declare
  store uuid := '73000000-0000-4000-8000-000000000001';
  t jsonb := public.get_merchant_tasks(store);
  o jsonb := public.get_merchant_overview(store);
begin
  if t is null then raise exception 'owner gets nothing'; end if;
  if t <> '{"new_orders":2,"processing_orders":2,"low_stock":0,"has_orders":true}'::jsonb then raise exception 'tasks %', t; end if;
  if t->'new_orders' <> o->'new_orders' or t->'processing_orders' <> o->'processing_orders' or t->'low_stock' <> o->'low_stock' then
    raise exception 'differs from overview % %', t, o;
  end if;
end $$;

select set_config('request.jwt.claims', '{"sub":"71000000-0000-4000-8000-000000000002","session_id":"72000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
begin
  if public.get_merchant_tasks('73000000-0000-4000-8000-000000000001') is not null then raise exception 'other owner reads tasks'; end if;
  if public.get_merchant_tasks('73000000-0000-4000-8000-000000000002') <> '{"new_orders":0,"processing_orders":0,"low_stock":0,"has_orders":false}'::jsonb then
    raise exception 'empty store %', public.get_merchant_tasks('73000000-0000-4000-8000-000000000002');
  end if;
end $$;

reset role;
select 'merchant_tasks ok' as result;
rollback;
