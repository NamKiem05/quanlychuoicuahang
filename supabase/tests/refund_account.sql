-- Run only on GrowDesk Test after 202612270001 (refund account from the guest); everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/refund_account.sql
-- Checks: the account table is closed to every client role; a guest cancelling a paid, pending transfer must
-- give a valid account (the old 3-argument call is refused), a cash order cancels without one; a guest gives
-- or corrects the account of an order the store rejected, with the right phone only, until refunded, and sees
-- only the last 4 digits; the owner sees the full number while due, a manager and the "done" list only the
-- last 4; recording the refund drops the full number; another store sees nothing.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('67000000-0000-4000-8000-000000000001', 'ra-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Chủ RA"}'),
  ('67000000-0000-4000-8000-000000000002', 'ra-manager@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Quản lý RA"}'),
  ('67000000-0000-4000-8000-000000000003', 'ra-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at)
  select ('68000000-0000-4000-8000-00000000000' || n)::uuid, ('67000000-0000-4000-8000-00000000000' || n)::uuid, now(), now()
  from generate_series(1, 3) n;

do $$
begin
  if has_table_privilege('anon', 'public.order_refund_accounts', 'select') or has_table_privilege('authenticated', 'public.order_refund_accounts', 'select') then
    raise exception 'account table readable'; end if;
  if has_table_privilege('authenticated', 'public.order_refund_accounts', 'insert') then raise exception 'account table writable'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.order_refund_accounts'::regclass) then raise exception 'no RLS'; end if;
  if has_function_privilege('anon', 'public.save_order_refund_account(public.orders, text, text, text)', 'execute')
    or has_function_privilege('authenticated', 'public.save_order_refund_account(public.orders, text, text, text)', 'execute')
    or has_function_privilege('anon', 'public.find_guest_food_order(text, text)', 'execute') then raise exception 'internal function granted'; end if;
  if not has_function_privilege('anon', 'public.guest_cancel_order(text, text, text, text, text, text)', 'execute')
    or not has_function_privilege('anon', 'public.guest_cancel_order(text, text, text)', 'execute')
    or not has_function_privilege('anon', 'public.guest_submit_refund_account(text, text, text, text, text)', 'execute')
    or not has_function_privilege('anon', 'public.guest_refund_account(text, text)', 'execute') then raise exception 'guest functions not granted'; end if;
  if has_function_privilege('anon', 'public.store_refunds(uuid, boolean, date, date, integer, integer)', 'execute') then raise exception 'anon reads refunds'; end if;
end $$;

do $$
declare
  owner uuid := '67000000-0000-4000-8000-000000000001';
  manager uuid := '67000000-0000-4000-8000-000000000002';
  other uuid := '67000000-0000-4000-8000-000000000003';
  category uuid; store uuid; other_store uuid;
  slug text := 'ra-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  -- p1: pending, paid transfer (guest cancels with an account); p2: pending cash; p3: pending transfer not paid;
  -- r1: paid transfer the store rejected; c1: confirmed paid transfer (guest cannot cancel); o1: another store.
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid(); p3 uuid := gen_random_uuid();
  r1 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); o1 uuid := gen_random_uuid();
  refused boolean; msg text; result jsonb; acc public.order_refund_accounts%rowtype; n integer;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  insert into public.business_categories(name, slug, merchandise_mode) values ('RA ' || slug, slug, 'food') returning id into category;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (owner, 'RA', slug, 'active', true, category) returning id into store;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (other, 'RA other', slug || '-o', 'active', true, category) returning id into other_store;
  insert into public.store_members(store_id, user_id, role) values (store, owner, 'owner') on conflict do nothing;
  insert into public.store_members(store_id, user_id, role, staff_role) values (store, manager, 'staff', 'manager');
  insert into public.store_members(store_id, user_id, role) values (other_store, other, 'owner') on conflict do nothing;
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, subtotal_vnd, total_vnd, created_at) values
    (p1, store, 'RA-P1', 'Khách 1', '0901 000 001', 'pickup', 'bank_transfer', 'pending', 'paid', 50000, 50000, now() - interval '2 hours'),
    (p2, store, 'RA-P2', 'Khách 2', '0901000002', 'pickup', 'cash_on_pickup', 'pending', 'unpaid', 30000, 30000, now()),
    (p3, store, 'RA-P3', 'Khách 3', '0901000003', 'pickup', 'bank_transfer', 'pending', 'awaiting_payment', 40000, 40000, now()),
    (r1, store, 'RA-R1', 'Khách 4', '0901000004', 'pickup', 'bank_transfer', 'rejected', 'paid', 70000, 70000, now() - interval '1 hour'),
    (c1, store, 'RA-C1', 'Khách 5', '0901000005', 'pickup', 'bank_transfer', 'confirmed', 'paid', 60000, 60000, now()),
    (o1, other_store, 'RA-O1', 'Khách O', '0901000009', 'pickup', 'bank_transfer', 'rejected', 'paid', 99000, 99000, now());

  -- 1. A paid, pending transfer: the old call and a call without account are refused, a bad account too.
  refused := false;
  begin perform public.guest_cancel_order('RA-P1', '0901000001', 'Đặt nhầm món rồi'); exception when sqlstate '22023' then refused := true; get stacked diagnostics msg = message_text; end;
  if not refused or msg <> 'refund account required' then raise exception '1: old call %', msg; end if;
  refused := false;
  begin perform public.guest_cancel_order('RA-P1', '0901000001', 'Đặt nhầm món rồi', 'Nguyễn Văn A', '0123456789', 'VCB'); exception when sqlstate '22023' then refused := true; get stacked diagnostics msg = message_text; end;
  if not refused or msg <> 'invalid refund account' then raise exception '1: accented name %', msg; end if;
  refused := false;
  begin perform public.guest_cancel_order('RA-P1', '0901000001', 'Đặt nhầm món rồi', 'NGUYEN VAN A', '12345', 'VCB'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '1: short account accepted'; end if;
  if (select status from public.orders where id = p1) <> 'pending' then raise exception '1: cancelled without account'; end if;
  -- Spaces and lower case are tidied; the order is cancelled and the account saved in the same call.
  result := public.guest_cancel_order('RA-P1', '0901000001', 'Đặt nhầm món rồi', '  nguyen  van a ', '0123 456.789', 'vcb');
  if result ->> 'status' <> 'cancelled' or (result ->> 'refund_account')::boolean is not true then raise exception '1: result %', result; end if;
  select * into acc from public.order_refund_accounts where order_id = p1;
  if acc.holder_name <> 'NGUYEN VAN A' or acc.account_number <> '0123456789' or acc.account_last4 <> '6789' or acc.bank_code <> 'VCB' or acc.store_id <> store then
    raise exception '1: saved %', row_to_json(acc); end if;
  if (select status from public.orders where id = p1) <> 'cancelled' then raise exception '1: not cancelled'; end if;

  -- 2. Cash and unpaid transfers cancel without an account; nothing is saved even if one is sent.
  perform public.guest_cancel_order('RA-P2', '0901000002', 'Đổi ý không ăn nữa');
  perform public.guest_cancel_order('RA-P3', '0901000003', 'Đổi ý không ăn nữa', 'NGUYEN VAN B', '0123456789', 'VCB');
  if exists (select 1 from public.order_refund_accounts where order_id in (p2, p3)) then raise exception '2: account saved for unpaid order'; end if;
  if (select count(*) from public.orders where id in (p2, p3) and status = 'cancelled') <> 2 then raise exception '2: not cancelled'; end if;
  -- A confirmed order still cannot be cancelled by the guest.
  refused := false;
  begin perform public.guest_cancel_order('RA-C1', '0901000005', 'Đặt nhầm món rồi', 'NGUYEN VAN C', '0123456789', 'VCB'); exception when sqlstate '22023' then refused := true; get stacked diagnostics msg = message_text; end;
  if not refused or msg <> 'cancellation unavailable' then raise exception '2: confirmed %', msg; end if;

  -- 3. The store rejected r1: the guest gives the account with the right phone only, once (202612280001).
  -- A wrong phone is answered, not raised (202612290004).
  if public.guest_submit_refund_account('RA-R1', '0909999999', 'TRAN THI D', '9876543210', 'MB') ->> 'error' is distinct from 'order not found' then
    raise exception '3: wrong phone accepted'; end if;
  result := public.guest_submit_refund_account('ra-r1', '0901000004', 'TRAN THI D', '9876543210', 'MB');
  if result ->> 'account_last4' <> '3210' or result ? 'account_number' then raise exception '3: result %', result; end if;
  refused := false;
  begin perform public.guest_submit_refund_account('RA-R1', '0901000004', 'TRAN THI DUNG', '98765432109', 'TCB');
  exception when sqlstate '55000' then refused := true; get stacked diagnostics msg = message_text; end;
  if not refused or msg <> 'refund account locked' then raise exception '3: second account accepted %', msg; end if;
  select * into acc from public.order_refund_accounts where order_id = r1;
  if acc.holder_name <> 'TRAN THI D' or acc.account_number <> '9876543210' or acc.account_last4 <> '3210' or acc.bank_code <> 'MB' then
    raise exception '3: first account changed %', row_to_json(acc); end if;
  -- Orders not waiting for a refund refuse it: still pending, confirmed, cash.
  for msg in select unnest(array['RA-C1:0901000005', 'RA-P2:0901000002']) loop
    refused := false;
    begin perform public.guest_submit_refund_account(split_part(msg, ':', 1), split_part(msg, ':', 2), 'NGUYEN VAN E', '0123456789', 'VCB');
    exception when sqlstate '22023' then refused := true; end;
    if not refused then raise exception '3: % accepted', msg; end if;
  end loop;
  -- The guest sees only the last 4 digits.
  result := public.guest_refund_account('RA-R1', '0901000004');
  if result ->> 'account_last4' <> '3210' or result ? 'account_number' or result ->> 'bank_code' <> 'MB' then raise exception '3: guest view %', result; end if;
  if public.guest_refund_account('RA-R1', '0900000000') is not null then raise exception '3: wrong phone sees the account'; end if;

  -- 4. The owner sees the full number while due; the manager only the last 4.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'session_id', '68000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
  if (select r.account_number from public.store_refunds(store, false) r where r.public_code = 'RA-P1') <> '0123456789'
    or (select r.account_holder || '/' || r.account_bank_code from public.store_refunds(store, false) r where r.public_code = 'RA-R1') <> 'TRAN THI D/MB' then
    raise exception '4: owner view'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '68000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  select count(*) into n from public.store_refunds(store, false) r where r.account_number is null and r.account_last4 is not null;
  if n <> 2 then raise exception '4: manager sees % masked rows', n; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', other, 'session_id', '68000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  if exists (select 1 from public.store_refunds(other_store, false) r where r.public_code like 'RA-P%' or r.public_code = 'RA-R1') then raise exception '4: other store'; end if;

  -- 5. Recording the refund drops the full number; the guest can no longer change it; "done" keeps holder and last 4.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'session_id', '68000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name) values ('store-refund-receipts', store || '/00000000-0000-4000-8000-0000000000aa.webp');
  perform public.store_record_order_refund(store, r1, 'FT999', null, store || '/00000000-0000-4000-8000-0000000000aa.webp');
  select * into acc from public.order_refund_accounts where order_id = r1;
  if acc.account_number is not null or acc.account_last4 <> '3210' or acc.holder_name <> 'TRAN THI D' then raise exception '5: after refund %', row_to_json(acc); end if;
  if (select account_number from public.order_refund_accounts where order_id = p1) is null then raise exception '5: other order masked'; end if;
  refused := false;
  begin perform public.guest_submit_refund_account('RA-R1', '0901000004', 'TRAN THI DUNG', '1111111111', 'TCB'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '5: changed after refund'; end if;
  if (select r.account_last4 || '/' || coalesce(r.account_number, '-') from public.store_refunds(store, true, today, today) r where r.public_code = 'RA-R1') <> '3210/-' then
    raise exception '5: done row'; end if;

  raise notice 'refund_account: all checks passed';
end $$;

rollback;
