-- Run only on GrowDesk Test after 202612290004 (limit on guessing guest orders); everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/guest_order_lookup_limit.sql
-- Checks: grants; a wrong pair counts once however often it is repeated; the 21st try is refused on every
-- function, also with a right pair; another network, the signed-in customer and the server are not refused;
-- IPv6 counts by /64; the limit ends after 15 minutes; no raw IP or phone is stored.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('69000000-0000-4000-8000-000000000001', 'gl-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('69000000-0000-4000-8000-000000000002', 'gl-guest@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');

do $$
declare f regprocedure; r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and (p.proname like '%\_unlimited' or p.proname in ('guest_order_pair_matches', 'guest_lookup_ip_hash', 'get_order_confirmation_details')) loop
      if has_function_privilege(r, f, 'execute') then raise exception '% may call %', r, f; end if;
    end loop;
    if has_table_privilege(r, 'public.guest_order_lookup_misses', 'select, insert, update, delete') then raise exception '% reaches the table', r; end if;
    if not has_function_privilege(r, 'public.track_guest_order(text, text)', 'execute') then raise exception '% cannot track', r; end if;
  end loop;
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like '%\_unlimited') <> 8 then raise exception 'inner functions'; end if;
end $$;

do $$
declare
  owner uuid := '69000000-0000-4000-8000-000000000001'; guest uuid := '69000000-0000-4000-8000-000000000002';
  category uuid; store uuid; slug text := 'gl-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  call text; refused boolean; n integer; r jsonb;
begin
  insert into public.business_categories(name, slug, merchandise_mode) values ('GL ' || slug, slug, 'food') returning id into category;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (owner, 'GL', slug, 'active', true, category) returning id into store;
  insert into public.orders (store_id, public_code, customer_name, customer_phone, fulfillment, payment_method, status, payment_status, subtotal_vnd, total_vnd, customer_user_id) values
    (store, 'GL-1', 'Khách 1', '0901 000 001', 'pickup', 'cash_on_pickup', 'pending', 'unpaid', 30000, 30000, null),
    (store, 'GL-2', 'Khách 2', '0901000002', 'pickup', 'cash_on_pickup', 'pending', 'unpaid', 30000, 30000, guest);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.headers', '{"cf-connecting-ip":"203.0.113.9"}', true);

  -- 1. The same wrong pair 40 times counts once; wrong pairs are answered, not raised.
  for n in 1..40 loop
    if public.track_guest_order('GL-1', '0909999999') is not null then raise exception '1: wrong phone'; end if;
  end loop;
  if (select count(*) from public.guest_order_lookup_misses where ip_hash = public.guest_lookup_ip_hash()) <> 1 then raise exception '1: counted more than once'; end if;
  if public.guest_cancel_order('GL-X1', '0901000001', 'Đặt nhầm món')->>'error' <> 'order not found'
    or public.guest_cancel_order('GL-X2', '0901000001', 'Đặt nhầm món', null, null, null)->>'error' <> 'order not found'
    or public.request_guest_order_cancellation('GL-X3', '0901000001', 'Đặt nhầm món')->>'error' <> 'order not found'
    or public.guest_submit_refund_account('GL-X4', '0901000001', 'A B', '123456789', 'VCB')->>'error' <> 'order not found'
    or public.create_guest_review('GL-X5', '0901000001', 5, '')->>'error' <> 'order not found'
    or public.guest_refund_account('GL-X6', '0901000001') is not null
    or public.guest_refund_receipts('GL-X7', '0901000001') <> '[]'::jsonb
    or public.claim_order_confirmation_email('GL-X8', '0901000001') is not null then raise exception '1: wrong pair answer'; end if;
  if (select count(*) from public.guest_order_lookup_misses where ip_hash = public.guest_lookup_ip_hash()) <> 9 then raise exception '1: a function does not count'; end if;
  -- 19 wrong pairs: a right one still works.
  for n in 1..10 loop perform public.track_guest_order('GL-Y' || n, '0901000001'); end loop;
  if public.track_guest_order('gl-1', '0901000001')->>'public_code' <> 'GL-1' then raise exception '1: right pair before the limit'; end if;
  perform public.track_guest_order('GL-Y11', '0901000001');

  -- 2. 20 wrong pairs: every function refuses, right pair included.
  foreach call in array array[
    $q$select public.track_guest_order('GL-1', '0901000001')$q$, $q$select public.track_guest_order('GL-Z', '0901000001')$q$,
    $q$select public.guest_cancel_order('GL-1', '0901000001', 'Đặt nhầm món')$q$,
    $q$select public.guest_cancel_order('GL-1', '0901000001', 'Đặt nhầm món', null, null, null)$q$,
    $q$select public.request_guest_order_cancellation('GL-1', '0901000001', 'Đặt nhầm món')$q$,
    $q$select public.guest_submit_refund_account('GL-1', '0901000001', 'A B', '123456789', 'VCB')$q$,
    $q$select public.guest_refund_account('GL-1', '0901000001')$q$, $q$select public.guest_refund_receipts('GL-1', '0901000001')$q$,
    $q$select public.create_guest_review('GL-1', '0901000001', 5, '')$q$, $q$select public.claim_order_confirmation_email('GL-1', '0901000001')$q$
  ] loop
    refused := false;
    begin execute call; exception when sqlstate 'PT429' then refused := true; end;
    if not refused then raise exception '2: not refused: %', call; end if;
  end loop;
  if (select status from public.orders where public_code = 'GL-1') <> 'pending' then raise exception '2: cancelled while refused'; end if;

  -- 3. The signed-in customer (own order only), the server, and another network.
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', guest)::text, true);
  if public.track_guest_order('GL-2', '0901000002') is null then raise exception '3: own order refused'; end if;
  refused := false;
  begin perform public.track_guest_order('GL-1', '0901000001'); exception when sqlstate 'PT429' then refused := true; end;
  if not refused then raise exception '3: another order allowed'; end if;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  if public.track_guest_order('GL-1', '0901000001') is null or public.track_guest_order('GL-Q', '0901000001') is not null then raise exception '3: server'; end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.headers', '{"cf-connecting-ip":"203.0.113.10"}', true);
  if public.track_guest_order('GL-1', '0901000001') is null then raise exception '3: other network refused'; end if;

  -- 4. IPv6: addresses of one /64 share the count, another /64 does not; a bad header does not break the page.
  for n in 1..20 loop
    perform set_config('request.headers', json_build_object('cf-connecting-ip', '2001:db8:1:2::' || n)::text, true);
    perform public.track_guest_order('GL-V' || n, '0901000001');
  end loop;
  refused := false;
  begin perform public.track_guest_order('GL-1', '0901000001'); exception when sqlstate 'PT429' then refused := true; end;
  if not refused then raise exception '4: /64 not shared'; end if;
  perform set_config('request.headers', '{"cf-connecting-ip":"2001:db8:1:3::1"}', true);
  if public.track_guest_order('GL-1', '0901000001') is null then raise exception '4: other /64'; end if;
  perform set_config('request.headers', '{"cf-connecting-ip":"abc"}', true);
  if public.track_guest_order('GL-1', '0901000001') is null then raise exception '4: bad header'; end if;

  -- 5. After 15 minutes the network may try again; a pair tried again then counts again.
  perform set_config('request.headers', '{"cf-connecting-ip":"203.0.113.9"}', true);
  update public.guest_order_lookup_misses set created_at = now() - interval '16 minutes' where ip_hash = public.guest_lookup_ip_hash();
  if public.track_guest_order('GL-1', '0901000001') is null then raise exception '5: still refused'; end if;
  perform public.track_guest_order('GL-Y1', '0901000001');
  if (select count(*) from public.guest_order_lookup_misses where ip_hash = public.guest_lookup_ip_hash() and created_at = now()) <> 1 then raise exception '5: retry not counted'; end if;
  if exists (select 1 from public.guest_order_lookup_misses where ip_hash !~ '^[0-9a-f]{64}$' or pair_hash !~ '^[0-9a-f]{64}$') then raise exception '5: raw value stored'; end if;

  -- 6. The guest's own cancellation still works.
  r := public.guest_cancel_order('GL-1', '0901000001', 'Đặt nhầm món');
  if r->>'status' <> 'cancelled' then raise exception '6: %', r; end if;
end $$;

select 'guest_order_lookup_limit: ok' as result;
rollback;
