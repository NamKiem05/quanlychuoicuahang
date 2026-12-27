-- Run only on GrowDesk Test after 202612270002 (refund receipts); everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/refund_receipts.sql
-- Checks: only the owner uploads a receipt into their own store's folder; the owner and a manager see
-- it (two files: one attached, one stray), a cashier and another store do not; the in-use check behind
-- the delete policy; the customer gets the refunds of their order (code + phone) with the receipt path, nobody else;
-- the internal check is not callable from outside.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('69000000-0000-4000-8000-000000000001', 'rr-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Chủ RR"}'),
  ('69000000-0000-4000-8000-000000000002', 'rr-manager@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('69000000-0000-4000-8000-000000000003', 'rr-cashier@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('69000000-0000-4000-8000-000000000004', 'rr-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at)
  select ('6a000000-0000-4000-8000-00000000000' || n)::uuid, ('69000000-0000-4000-8000-00000000000' || n)::uuid, now(), now()
  from generate_series(1, 4) n;

do $$
declare
  category uuid;
  slug text := 'rr-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  store uuid := '6b000000-0000-4000-8000-000000000001';
  other_store uuid := '6b000000-0000-4000-8000-000000000002';
begin
  if has_function_privilege('authenticated', 'public.refund_receipt_usable(uuid, text)', 'execute') then raise exception 'usable check callable'; end if;
  if has_function_privilege('anon', 'public.store_record_order_refund(uuid, uuid, text, text, text)', 'execute') then raise exception 'anon records refunds'; end if;
  if not has_function_privilege('anon', 'public.guest_refund_receipts(text, text)', 'execute') then raise exception 'guest receipts not granted'; end if;
  if (select public from storage.buckets where id = 'store-refund-receipts') then raise exception 'bucket is public'; end if;

  insert into public.business_categories(name, slug, merchandise_mode) values ('RR ' || slug, slug, 'food') returning id into category;
  insert into public.stores(id, created_by, name, slug, status, accepts_orders, business_category_id) values
    (store, '69000000-0000-4000-8000-000000000001', 'RR', slug, 'active', true, category),
    (other_store, '69000000-0000-4000-8000-000000000004', 'RR other', slug || '-o', 'active', true, category);
  insert into public.store_members(store_id, user_id, role) values (store, '69000000-0000-4000-8000-000000000001', 'owner') on conflict do nothing;
  insert into public.store_members(store_id, user_id, role, staff_role) values
    (store, '69000000-0000-4000-8000-000000000002', 'staff', 'manager'), (store, '69000000-0000-4000-8000-000000000003', 'staff', 'cashier');
  insert into public.store_members(store_id, user_id, role) values (other_store, '69000000-0000-4000-8000-000000000004', 'owner') on conflict do nothing;
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, subtotal_vnd, total_vnd) values
    ('6c000000-0000-4000-8000-000000000001', store, 'RR-1', 'Khách 1', '0901 000 001', 'pickup', 'bank_transfer', 'cancelled', 'paid', 50000, 50000);
end $$;

-- 1. The owner uploads into their store's folder, not into another store's.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"69000000-0000-4000-8000-000000000001","session_id":"6a000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
insert into storage.objects (bucket_id, name) values
  ('store-refund-receipts', '6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000001.webp'),
  ('store-refund-receipts', '6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000002.webp');
do $$
declare refused boolean := false;
begin
  begin
    insert into storage.objects (bucket_id, name) values ('store-refund-receipts', '6b000000-0000-4000-8000-000000000002/6d000000-0000-4000-8000-000000000009.webp');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '1: owner uploaded into another store'; end if;
  -- Records the refund with the first file.
  if not public.store_record_order_refund('6b000000-0000-4000-8000-000000000001', '6c000000-0000-4000-8000-000000000001', null, null,
      '6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000001.webp') then raise exception '1: not recorded'; end if;
  if (select r.receipt_path from public.store_refunds('6b000000-0000-4000-8000-000000000001', true) r where r.public_code = 'RR-1')
      <> '6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000001.webp' then raise exception '1: receipt not listed'; end if;
end $$;
-- 2. Deleting (Storage API only, checked in the browser test): the delete policy refuses a file in use.
do $$ begin
  if not public.refund_receipt_in_use('6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000001.webp') then raise exception '2: not in use'; end if;
  if public.refund_receipt_in_use('6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000002.webp') then raise exception '2: stray in use'; end if;
end $$;

-- 3. A manager sees it but cannot upload; a cashier and another store's owner see nothing.
select set_config('request.jwt.claims', '{"sub":"69000000-0000-4000-8000-000000000002","session_id":"6a000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
declare refused boolean := false;
begin
  if (select count(*) from storage.objects where bucket_id = 'store-refund-receipts' and name like '6b000000-0000-4000-8000-000000000001/%') <> 2 then raise exception '3: manager does not see it'; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('store-refund-receipts', '6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000003.webp');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '3: manager uploaded'; end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"69000000-0000-4000-8000-000000000003","session_id":"6a000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ begin
  if exists (select 1 from storage.objects where bucket_id = 'store-refund-receipts' and name like '6b000000-0000-4000-8000-000000000001/%') then raise exception '3: cashier sees it'; end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"69000000-0000-4000-8000-000000000004","session_id":"6a000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$ begin
  if exists (select 1 from storage.objects where bucket_id = 'store-refund-receipts' and name like '6b000000-0000-4000-8000-000000000001/%') then raise exception '3: other store sees it'; end if;
end $$;

-- 4. The customer (anon) gets the refund of their order with its receipt; a wrong phone gets nothing,
--    and anon cannot list the bucket.
reset role;
set local role anon;
do $$
declare r jsonb;
begin
  r := public.guest_refund_receipts('rr-1', '0901000001');
  if jsonb_array_length(r) <> 1 or r->0->>'kind' <> 'cancelled' or (r->0->>'amount_vnd')::bigint <> 50000
    or r->0->>'receipt_path' <> '6b000000-0000-4000-8000-000000000001/6d000000-0000-4000-8000-000000000001.webp' then raise exception '4: guest receipts %', r; end if;
  if public.guest_refund_receipts('RR-1', '0909999999') <> '[]'::jsonb then raise exception '4: wrong phone'; end if;
  if exists (select 1 from storage.objects where bucket_id = 'store-refund-receipts') then raise exception '4: anon lists receipts'; end if;
end $$;
reset role;

do $$ begin raise notice 'refund_receipts: all checks passed'; end $$;

rollback;
