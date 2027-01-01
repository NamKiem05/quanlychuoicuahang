-- Run only on GrowDesk Test after 202701010006_staff_takeaway_payment.sql; everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/staff_takeaway_payment.sql
-- Checks: who may collect (permission, open shift, same store), only staff takeaways, cash and transfer
-- count once in the member's shift, the order can still be finished, and the SePay webhook pays it.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('63000000-0000-4000-8000-000000000001', 'stp-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('63000000-0000-4000-8000-000000000002', 'stp-cashier@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('63000000-0000-4000-8000-000000000003', 'stp-waiter@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('63000000-0000-4000-8000-000000000004', 'stp-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at)
  select ('64' || substr(id::text, 3))::uuid, id, now(), now() from auth.users where email like 'stp-%@example.invalid';

do $$
begin
  if has_function_privilege('anon', 'public.store_collect_staff_takeaway(uuid, uuid, text)', 'execute')
    or has_function_privilege('anon', 'public.store_request_staff_takeaway_transfer(uuid, uuid)', 'execute') then raise exception 'anon can collect'; end if;
  if not has_function_privilege('authenticated', 'public.store_collect_staff_takeaway(uuid, uuid, text)', 'execute') then raise exception 'not granted'; end if;
end $$;

create function pg_temp.sign_in(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', format('{"sub":"63000000-0000-4000-8000-00000000000%s","session_id":"64000000-0000-4000-8000-00000000000%s","role":"authenticated"}', n, n), true)
$$;
create function pg_temp.refusal(command text) returns text language plpgsql as $$
begin execute command; return 'accepted'; exception when others then return sqlerrm; end $$;

do $$
declare
  owner uuid := '63000000-0000-4000-8000-000000000001'; cashier uuid := '63000000-0000-4000-8000-000000000002';
  waiter uuid := '63000000-0000-4000-8000-000000000003'; other uuid := '63000000-0000-4000-8000-000000000004';
  slug text := 'stp-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  category uuid; store uuid; other_store uuid; tea uuid; table_a uuid;
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; guest uuid; dine uuid; r jsonb; ref text; msg text; o public.orders%rowtype; t record;
begin
  insert into public.business_categories(name, slug, merchandise_mode) values ('STP ' || slug, slug, 'food') returning id into category;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id) values (owner, 'STP', slug, 'active', true, category) returning id into store;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id) values (other, 'STP other', slug || '-o', 'active', true, category) returning id into other_store;
  insert into public.store_members(store_id, user_id, role) values (store, owner, 'owner'), (other_store, other, 'owner') on conflict do nothing;
  insert into public.store_members(store_id, user_id, role, staff_role) values (store, cashier, 'staff', 'cashier'), (store, waiter, 'staff', 'waiter');
  insert into public.products(store_id, name, slug, price_vnd, status) values (store, 'Trà', 'tra', 30000, 'active') returning id into tea;
  insert into public.store_payment_methods(store_id, bank_code, bank_name, account_number, account_name) values (store, 'VCB', 'Vietcombank', '0011223355', 'QUAN STP');
  perform pg_temp.sign_in(1);
  table_a := public.store_save_table(store, null, 'Bàn 1', '', 1, true);

  perform pg_temp.sign_in(3);
  r := public.store_create_staff_order(store, null, '', null, '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 2)));
  select id into strict o1 from public.orders where public_code = r ->> 'public_code';
  r := public.store_create_staff_order(store, table_a, '', null, '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict dine from public.orders where public_code = r ->> 'public_code';

  -- 1. A waiter never takes money; a cashier needs an open shift; another store is refused.
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', store, o1, 'cash'));
  if msg <> 'not authorized' then raise exception '1 waiter: %', msg; end if;
  msg := pg_temp.refusal(format('select public.store_request_staff_takeaway_transfer(%L, %L)', store, o1));
  if msg <> 'not authorized' then raise exception '1 waiter QR: %', msg; end if;
  perform pg_temp.sign_in(4);
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', store, o1, 'cash'));
  if msg <> 'not authorized' then raise exception '1 other store: %', msg; end if;
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', other_store, o1, 'cash'));
  if msg <> 'order not found' then raise exception '1 order of another store: %', msg; end if;
  perform pg_temp.sign_in(2);
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', store, o1, 'cash'));
  if msg <> 'cash shift required' then raise exception '1 no shift: %', msg; end if;
  msg := pg_temp.refusal(format('select public.store_request_staff_takeaway_transfer(%L, %L)', store, o1));
  if msg <> 'cash shift required' then raise exception '1 no shift QR: %', msg; end if;
  perform public.store_open_cash_shift(store, 0);

  -- 2. Cash: paid once, still cooking; a second click changes nothing; then finished as usual.
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', store, o1, 'card'));
  if msg <> 'invalid payment method' then raise exception '2 method: %', msg; end if;
  r := public.store_collect_staff_takeaway(store, o1, 'cash');
  select * into o from public.orders where id = o1;
  if not (r ->> 'newly_paid')::boolean or o.payment_status <> 'paid' or o.payment_method <> 'cash_on_pickup' or o.payment_confirmed_by <> cashier or o.status <> 'confirmed' then
    raise exception '2 cash: % %', r, row_to_json(o); end if;
  r := public.store_collect_staff_takeaway(store, o1, 'bank_transfer');
  if (r ->> 'newly_paid')::boolean or (select payment_method from public.orders where id = o1) <> 'cash_on_pickup' then raise exception '2 paid twice'; end if;
  perform pg_temp.sign_in(1);
  perform public.store_update_order_status(store, o1, 'preparing');
  perform public.store_update_order_status(store, o1, 'ready');
  perform public.store_update_order_status(store, o1, 'completed');
  if (select payment_confirmed_by from public.orders where id = o1) <> cashier then raise exception '2 handing over moved the money'; end if;

  -- 3. Table rounds and guest orders are not takeaways of staff.
  perform pg_temp.sign_in(2);
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', store, dine, 'cash'));
  if msg <> 'order not found' then raise exception '3 table: %', msg; end if;
  perform set_config('request.jwt.claims', '{}', true);
  r := public.create_guest_order(slug, 'Khách', '0912345678', '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict guest from public.orders where public_code = r ->> 'public_code';
  perform pg_temp.sign_in(2);
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', store, guest, 'cash'));
  if msg <> 'order not found' then raise exception '3 guest: %', msg; end if;

  -- 4. Transfer confirmed by hand, without SePay.
  r := public.store_create_staff_order(store, null, '', null, '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict o2 from public.orders where public_code = r ->> 'public_code';
  msg := pg_temp.refusal(format('select public.store_request_staff_takeaway_transfer(%L, %L)', store, o2));
  if msg <> 'sepay not connected' then raise exception '4 no SePay: %', msg; end if;
  perform public.store_collect_staff_takeaway(store, o2, 'bank_transfer');
  select * into t from public.cash_shift_totals(store, cashier, now() - interval '1 hour', now() + interval '1 hour');
  if t.cash_vnd <> 60000 or t.transfer_vnd <> 30000 or t.unrecorded_vnd <> 0 then raise exception '4 shift: %', t; end if;

  -- 5. SePay: same QR twice keeps its reference; a wrong amount leaves it open; the right one pays it.
  insert into public.store_sepay_webhook_keys(store_id, secret_hash, enabled) values (store, repeat('b', 64), true);
  r := public.store_create_staff_order(store, null, '', null, '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 3)));
  select id into strict o3 from public.orders where public_code = r ->> 'public_code';
  r := public.store_request_staff_takeaway_transfer(store, o3);
  ref := r ->> 'payment_reference';
  if ref !~ '^GD[A-F0-9]{16}$' or (r ->> 'amount_vnd')::bigint <> 90000 then raise exception '5 request: %', r; end if;
  if public.store_request_staff_takeaway_transfer(store, o3) ->> 'payment_reference' <> ref then raise exception '5 reference changed'; end if;
  select * into o from public.orders where id = o3;
  if o.held_for_payment or o.status <> 'confirmed' or o.payment_status <> 'awaiting_payment' then raise exception '5 left the kitchen: %', row_to_json(o); end if;
  if public.process_sepay_bank_transfer(store, 'stp-1', '0011223355', 80000, ref, ref) <> 'amount_mismatch' then raise exception '5 amount'; end if;
  if public.process_sepay_bank_transfer(store, 'stp-2', '0011223355', 90000, ref, ref) <> 'confirmed' then raise exception '5 not confirmed'; end if;
  if public.process_sepay_bank_transfer(store, 'stp-2', '0011223355', 90000, ref, ref) <> 'duplicate' then raise exception '5 duplicate'; end if;
  if (select payment_status || payment_confirmation_source from public.orders where id = o3) <> 'paidsepay' then raise exception '5 not paid'; end if;
  msg := pg_temp.refusal(format('select public.store_request_staff_takeaway_transfer(%L, %L)', store, o3));
  if msg <> 'order changed' then raise exception '5 QR of a paid order: %', msg; end if;

  -- 6. The guest asked for a QR, then pays cash: cash in the shift. A cancelled order is not collected.
  r := public.store_create_staff_order(store, null, '', null, '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict o4 from public.orders where public_code = r ->> 'public_code';
  perform public.store_request_staff_takeaway_transfer(store, o4);
  perform public.store_collect_staff_takeaway(store, o4, 'cash');
  select * into t from public.cash_shift_totals(store, cashier, now() - interval '1 hour', now() + interval '1 hour');
  if t.cash_vnd <> 90000 then raise exception '6 cash: %', t; end if;
  r := public.store_create_staff_order(store, null, '', null, '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict o4 from public.orders where public_code = r ->> 'public_code';
  perform public.store_update_order_status(store, o4, 'cancelled');
  msg := pg_temp.refusal(format('select public.store_collect_staff_takeaway(%L, %L, %L)', store, o4, 'cash'));
  if msg <> 'order is closed' then raise exception '6 cancelled: %', msg; end if;
end $$;

select 'staff_takeaway_payment: ok' as result;
rollback;
