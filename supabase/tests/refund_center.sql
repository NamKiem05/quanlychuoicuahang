-- Run only on GrowDesk Test after 202612260006 (refund page); everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/refund_center.sql
-- Checks: the owner and a manager read the refund list of their store, a cashier and another store do
-- not; "to refund" lists only cancelled/rejected transfers that were paid and not refunded yet, oldest
-- first, with the count and total; only the owner records a refund, once, with an optional bank code and
-- note (too long is refused) and a receipt photo (202612270002); "done" lists cancelled refunds and
-- refunds after completion between Vietnam dates, newest first, with the recorder's name, never an e-mail.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('65000000-0000-4000-8000-000000000001', 'rf-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Chủ RF"}'),
  ('65000000-0000-4000-8000-000000000002', 'rf-manager@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Quản lý RF"}'),
  ('65000000-0000-4000-8000-000000000003', 'rf-cashier@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Thu ngân RF"}'),
  ('65000000-0000-4000-8000-000000000004', 'rf-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at)
  select ('66000000-0000-4000-8000-00000000000' || n)::uuid, ('65000000-0000-4000-8000-00000000000' || n)::uuid, now(), now()
  from generate_series(1, 4) n;

do $$
begin
  if has_function_privilege('anon', 'public.store_refunds(uuid, boolean, date, date, integer, integer)', 'execute') then raise exception 'anon reads refunds'; end if;
  if not has_function_privilege('authenticated', 'public.store_refunds(uuid, boolean, date, date, integer, integer)', 'execute') then raise exception 'refunds not granted'; end if;
  if has_function_privilege('anon', 'public.store_record_order_refund(uuid, uuid, text, text, text)', 'execute') then raise exception 'anon records refunds'; end if;
  if exists (select 1 from pg_proc where proname = 'store_record_order_refund' and pronargs in (2, 4)) then raise exception 'old function without receipt left'; end if;
end $$;

do $$
declare
  owner uuid := '65000000-0000-4000-8000-000000000001';
  manager uuid := '65000000-0000-4000-8000-000000000002';
  cashier uuid := '65000000-0000-4000-8000-000000000003';
  other uuid := '65000000-0000-4000-8000-000000000004';
  category uuid; store uuid; other_store uuid;
  slug text := 'rf-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  -- c1/c2: cancelled and rejected transfers, paid, to refund; c3: cancelled cash (nothing to refund);
  -- c4: cancelled transfer never paid; done1: completed transfer refunded in part afterwards.
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); c3 uuid := gen_random_uuid(); c4 uuid := gen_random_uuid(); done1 uuid := gen_random_uuid();
  o_other uuid := gen_random_uuid();
  rc1 text; rc1b text; rc2 text;
  n integer; total bigint; codes text; refused boolean; rec public.orders%rowtype; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  insert into public.business_categories(name, slug, merchandise_mode) values ('RF ' || slug, slug, 'food') returning id into category;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (owner, 'RF', slug, 'active', true, category) returning id into store;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (other, 'RF other', slug || '-o', 'active', true, category) returning id into other_store;
  insert into public.store_members(store_id, user_id, role) values (store, owner, 'owner') on conflict do nothing;
  insert into public.store_members(store_id, user_id, role, staff_role) values (store, manager, 'staff', 'manager'), (store, cashier, 'staff', 'cashier');
  insert into public.store_members(store_id, user_id, role) values (other_store, other, 'owner') on conflict do nothing;
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, subtotal_vnd, total_vnd, created_at) values
    (c1, store, 'RF-1', 'Khách 1', '0900000001', 'pickup', 'bank_transfer', 'cancelled', 'paid', 50000, 50000, now() - interval '3 hours'),
    (c2, store, 'RF-2', 'Khách 2', '0900000002', 'pickup', 'bank_transfer', 'rejected', 'paid', 70000, 70000, now() - interval '1 hour'),
    (c3, store, 'RF-3', 'Khách 3', '0900000003', 'pickup', 'cash_on_pickup', 'cancelled', 'unpaid', 30000, 30000, now()),
    (c4, store, 'RF-4', 'Khách 4', '0900000004', 'pickup', 'bank_transfer', 'cancelled', 'unpaid', 40000, 40000, now()),
    (done1, store, 'RF-5', 'Khách 5', '0900000005', 'pickup', 'bank_transfer', 'completed', 'paid', 90000, 90000, now() - interval '2 hours'),
    (o_other, other_store, 'RF-O', 'Khách O', '0900000009', 'pickup', 'bank_transfer', 'cancelled', 'paid', 99000, 99000, now());
  -- Receipt photos the owner uploaded (202612270002).
  rc1 := store || '/' || gen_random_uuid() || '.webp'; rc1b := store || '/' || gen_random_uuid() || '.webp'; rc2 := store || '/' || gen_random_uuid() || '.jpg';
  insert into storage.objects (bucket_id, name) values ('store-refund-receipts', rc1), ('store-refund-receipts', rc1b), ('store-refund-receipts', rc2);
  insert into public.order_adjustments (store_id, order_id, kind, amount_vnd, reason, request_key, created_by)
    values (store, done1, 'refund', 15000, 'giao thiếu 1 ly', gen_random_uuid(), owner);

  -- 1. The manager reads "to refund": only c1 and c2, oldest first, with the count and total.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '66000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  select count(*), max(r.total_amount_vnd), string_agg(r.public_code, ',' order by r.happened_at) into n, total, codes from public.store_refunds(store, false) r;
  if n <> 2 or total <> 120000 or codes <> 'RF-1,RF-2' then raise exception '1: to refund % % %', n, total, codes; end if;
  if (select max(total_count) from public.store_refunds(store, false, null, null, 1, 0)) <> 2 then raise exception '1: count with a page of 1'; end if;
  -- A manager cannot record it.
  refused := false;
  begin perform public.store_record_order_refund(store, c1, null, null, rc1); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '1: manager recorded a refund'; end if;

  -- 2. A cashier and another store's owner read nothing.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', cashier, 'session_id', '66000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform 1 from public.store_refunds(store, false); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '2: cashier read refunds'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', other, 'session_id', '66000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform 1 from public.store_refunds(store, true); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '2: other store read refunds'; end if;
  refused := false;
  begin perform public.store_record_order_refund(store, c1, null, null, rc1); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '2: other store recorded a refund'; end if;

  -- 3. The owner records c1 with a bank code and a note; pressing again changes nothing.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'session_id', '66000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_record_order_refund(store, c1, repeat('x', 61), null, rc1); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: too long reference accepted'; end if;
  if not public.store_record_order_refund(store, c1, '  FT123  ', ' đã chuyển lại ', rc1) then raise exception '3: not recorded'; end if;
  select * into rec from public.orders where id = c1;
  if rec.refunded_at is null or rec.refund_amount_vnd <> 50000 or rec.refunded_by <> owner or rec.refund_reference <> 'FT123' or rec.refund_note <> 'đã chuyển lại' or rec.refund_receipt_path <> rc1 then
    raise exception '3: recorded %', row_to_json(rec); end if;
  if public.store_record_order_refund(store, c1, 'OTHER', 'khác', rc1b) then raise exception '3: second press recorded'; end if;
  if (select refund_reference from public.orders where id = c1) <> 'FT123' then raise exception '3: recorded twice'; end if;
  -- Without a receipt, or with the one already used for c1: refused. Without code or note: fine.
  refused := false;
  begin perform public.store_record_order_refund(store, c2, null, null, null); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: no receipt accepted'; end if;
  refused := false;
  begin perform public.store_record_order_refund(store, c2, null, null, rc1); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: receipt reused'; end if;
  perform public.store_record_order_refund(store, c2, null, null, rc2);
  if (select refund_reference is not null or refunded_at is null or refund_receipt_path <> rc2 from public.orders where id = c2) then raise exception '3: c2 refund'; end if;
  -- Not refundable: cash and unpaid transfers.
  refused := false;
  begin perform public.store_record_order_refund(store, c3, null, null, rc1b); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: cash refunded'; end if;
  refused := false;
  begin perform public.store_record_order_refund(store, c4, null, null, rc1b); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: unpaid refunded'; end if;
  if exists (select 1 from public.store_refunds(store, false)) then raise exception '3: still to refund'; end if;

  -- 4. "Done" today: both cancelled refunds and the partial one, newest first, names not e-mails.
  select count(*), max(r.total_amount_vnd), string_agg(r.kind || ':' || r.public_code, ',' order by r.happened_at desc, r.row_id) into n, total, codes
    from public.store_refunds(store, true, today, today) r;
  if n <> 3 or total <> 135000 then raise exception '4: done % % %', n, total, codes; end if;
  if codes not like '%cancelled:RF-1%' or codes not like '%cancelled:RF-2%' or codes not like '%partial:RF-5%' then raise exception '4: kinds %', codes; end if;
  if exists (select 1 from public.store_refunds(store, true, today, today) r where r.recorded_by_name like '%@%') then raise exception '4: e-mail shown'; end if;
  if (select r.recorded_by_name from public.store_refunds(store, true, today, today) r where r.public_code = 'RF-1') <> 'Chủ RF' then raise exception '4: recorder name'; end if;
  if (select r.note from public.store_refunds(store, true, today, today) r where r.kind = 'partial') <> 'giao thiếu 1 ly' then raise exception '4: partial reason'; end if;
  -- Another day range shows nothing; another store's refund never appears.
  if exists (select 1 from public.store_refunds(store, true, today - 10, today - 5)) then raise exception '4: wrong dates'; end if;
  if exists (select 1 from public.store_refunds(store, true, today, today) r where r.public_code = 'RF-O') then raise exception '4: other store row'; end if;

  -- 5. The extra columns cannot be set without a refund.
  refused := false;
  begin update public.orders set refund_note = 'x' where id = c3; exception when check_violation then refused := true; end;
  if not refused then raise exception '5: note without refund'; end if;

  raise notice 'refund_center: all checks passed';
end $$;

rollback;
