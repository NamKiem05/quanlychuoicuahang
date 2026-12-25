-- Run only on GrowDesk Test after 202612260001_table_bill_sepay.sql; everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/table_bill_sepay.sql
-- Checks: who may ask for a table QR (permission, open shift, SePay live), the amount computed on the
-- server (coupon included), one request per bill, another store cannot read it, and the webhook:
-- wrong amount leaves the bill open, the right amount closes it exactly as a cashier would (coupon
-- used once, method transfer, source sepay, confirmed by the cashier), a repeated delivery changes
-- nothing, a bill changed after the QR stays open.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('61000000-0000-4000-8000-000000000001', 'tbs-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('61000000-0000-4000-8000-000000000002', 'tbs-cashier@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('61000000-0000-4000-8000-000000000003', 'tbs-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('62000000-0000-4000-8000-000000000001', '61000000-0000-4000-8000-000000000001', now(), now()),
  ('62000000-0000-4000-8000-000000000002', '61000000-0000-4000-8000-000000000002', now(), now()),
  ('62000000-0000-4000-8000-000000000003', '61000000-0000-4000-8000-000000000003', now(), now());

-- Grants: the table only through functions; the webhook and internal helpers not for clients.
do $$
begin
  if has_table_privilege('authenticated', 'public.table_bill_payment_requests', 'select') then raise exception 'requests readable'; end if;
  if not has_function_privilege('authenticated', 'public.store_request_table_bill_transfer(uuid, uuid, uuid[], text)', 'execute') then raise exception 'request not granted'; end if;
  if has_function_privilege('anon', 'public.store_request_table_bill_transfer(uuid, uuid, uuid[], text)', 'execute') then raise exception 'anon can request'; end if;
  if has_function_privilege('authenticated', 'public.process_sepay_table_bill_transfer(uuid, text, text, bigint, text, text)', 'execute') then raise exception 'webhook callable by members'; end if;
  if not has_function_privilege('service_role', 'public.process_sepay_table_bill_transfer(uuid, text, text, bigint, text, text)', 'execute') then raise exception 'webhook not granted to service role'; end if;
  if has_function_privilege('authenticated', 'public.settle_table_bill_core(uuid, uuid, uuid[], text, uuid, text)', 'execute') then raise exception 'core callable'; end if;
  if has_function_privilege('authenticated', 'public.table_bill_promotion_discount(uuid, text, bigint, boolean)', 'execute') then raise exception 'discount helper callable'; end if;
  if has_function_privilege('authenticated', 'public.store_settle_table_bill(uuid, uuid, uuid[], text)', 'execute') then raise exception 'old settle callable again'; end if;
end $$;

do $$
declare
  owner uuid := '61000000-0000-4000-8000-000000000001';
  cashier uuid := '61000000-0000-4000-8000-000000000002';
  other uuid := '61000000-0000-4000-8000-000000000003';
  owner_claims text := '{"sub":"61000000-0000-4000-8000-000000000001","session_id":"62000000-0000-4000-8000-000000000001","role":"authenticated"}';
  cashier_claims text := '{"sub":"61000000-0000-4000-8000-000000000002","session_id":"62000000-0000-4000-8000-000000000002","role":"authenticated"}';
  other_claims text := '{"sub":"61000000-0000-4000-8000-000000000003","session_id":"62000000-0000-4000-8000-000000000003","role":"authenticated"}';
  category uuid; store uuid; other_store uuid; noodles uuid; tea uuid; table_a uuid; token text;
  slug text := 'tbs-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  r jsonb; o1 uuid; o2 uuid; o3 uuid; o4 uuid;
  req jsonb; req2 jsonb; req3 jsonb; ref text; result text; refused boolean; v_sum bigint;
begin
  insert into public.business_categories(name, slug, merchandise_mode) values ('TBS ' || slug, slug, 'food') returning id into category;
  -- No billing owner: a legacy store keeps every plan feature (promotions, cash shifts).
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (owner, 'TBS', slug, 'active', true, category) returning id into store;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (other, 'TBS other', slug || '-o', 'active', true, category) returning id into other_store;
  insert into public.store_members(store_id, user_id, role) values (store, owner, 'owner') on conflict do nothing;
  insert into public.store_members(store_id, user_id, role, staff_role) values (store, cashier, 'staff', 'cashier');
  insert into public.store_members(store_id, user_id, role) values (other_store, other, 'owner') on conflict do nothing;
  insert into public.products(store_id, name, slug, price_vnd, status) values (store, 'Bún bò', 'bun-bo', 50000, 'active') returning id into noodles;
  insert into public.products(store_id, name, slug, price_vnd, status) values (store, 'Trà đá', 'tra-da', 30000, 'active') returning id into tea;
  insert into public.store_promotions(store_id, code, discount_type, discount_value, minimum_subtotal_vnd, usage_limit)
    values (store, 'GIAM10', 'percent', 10, 0, 5);
  insert into public.store_payment_methods(store_id, bank_code, bank_name, account_number, account_name)
    values (store, 'VCB', 'Vietcombank', '0011223344', 'QUAN TBS');

  perform set_config('request.jwt.claims', owner_claims, true);
  perform public.store_set_dine_in_enabled(store, true);
  table_a := public.store_save_table(store, null, 'Bàn 1', '', 1, true);
  select qr_token into strict token from public.store_tables where id = table_a;

  perform set_config('request.jwt.claims', '{}', true);
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', noodles, 'quantity', 2)));
  select id into strict o1 from public.orders where public_code = r ->> 'public_code';
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict o2 from public.orders where public_code = r ->> 'public_code';

  perform set_config('request.jwt.claims', owner_claims, true);
  -- 1. A round still waiting for confirmation: no QR yet.
  refused := false;
  begin perform public.store_request_table_bill_transfer(store, table_a, array[o1, o2]);
  exception when others then refused := sqlerrm like '%sepay not connected%' or sqlerrm like '%unconfirmed%'; end;
  if not refused then raise exception '1: unconfirmed bill got a QR'; end if;
  perform public.store_update_order_status(store, o1, 'confirmed');
  perform public.store_update_order_status(store, o2, 'confirmed');

  -- 2. No live SePay connection: refused, the app falls back to confirming by hand.
  refused := false;
  begin perform public.store_request_table_bill_transfer(store, table_a, array[o1, o2]);
  exception when sqlstate '22023' then refused := sqlerrm like '%sepay not connected%'; end;
  if not refused then raise exception '2: request without SePay'; end if;
  insert into public.store_sepay_webhook_keys(store_id, secret_hash, enabled) values (store, repeat('a', 64), true);

  -- 3. A cashier without an open shift cannot ask for the QR.
  perform set_config('request.jwt.claims', cashier_claims, true);
  refused := false;
  begin perform public.store_request_table_bill_transfer(store, table_a, array[o1, o2], 'giam10');
  exception when sqlstate 'P0001' then refused := sqlerrm like '%cash shift required%'; end;
  if not refused then raise exception '3: no shift accepted'; end if;
  perform public.store_open_cash_shift(store, 0);

  -- 4. Amount from the server: 130 000 - 10 % = 117 000; same bill again -> same request.
  req := public.store_request_table_bill_transfer(store, table_a, array[o2, o1, o1], 'giam10');
  ref := req ->> 'payment_reference';
  if (req ->> 'amount_vnd')::bigint <> 117000 or (req ->> 'discount_vnd')::bigint <> 13000 or ref !~ '^GB[A-F0-9]{16}$' then raise exception '4: %', req; end if;
  req2 := public.store_request_table_bill_transfer(store, table_a, array[o1, o2], 'GIAM10');
  if req2 ->> 'request_id' <> req ->> 'request_id' then raise exception '4: second request %', req2; end if;
  if (select payment_status from public.orders where id = o1) <> 'unpaid'
    or (select usage_count from public.store_promotions where store_id = store and code = 'GIAM10') <> 0 then
    raise exception '4: asking for the QR changed the bill';
  end if;

  -- 5. Another store's owner sees nothing and cannot ask for this bill.
  perform set_config('request.jwt.claims', other_claims, true);
  if public.store_table_bill_transfer_status(store, (req ->> 'request_id')::uuid) is not null
    or public.store_table_bill_transfer_status(other_store, (req ->> 'request_id')::uuid) is not null then
    raise exception '5: status leaked';
  end if;
  refused := false;
  begin perform public.store_request_table_bill_transfer(store, table_a, array[o1, o2]);
  exception when sqlstate '42501' then refused := true; end;
  if not refused then raise exception '5: other store asked for the QR'; end if;

  -- Webhook: no user (service role).
  perform set_config('request.jwt.claims', '{}', true);

  -- 6. Wrong amount: recorded, bill open, request to review.
  result := public.process_sepay_table_bill_transfer(store, 'tbs-1', '0011223344', 100000, 'CK ' || ref, ref);
  if result <> 'amount_mismatch' or (select payment_status from public.orders where id = o1) <> 'unpaid'
    or (select status from public.table_bill_payment_requests where payment_reference = ref) <> 'review' then
    raise exception '6: %', result;
  end if;
  -- Another account: same.
  result := public.process_sepay_table_bill_transfer(store, 'tbs-2', '9999999999', 117000, ref, ref);
  if result <> 'account_mismatch' then raise exception '6b: %', result; end if;

  -- 7. Right amount: the bill closes as the cashier would close it.
  result := public.process_sepay_table_bill_transfer(store, 'tbs-3', '0011223344', 117000, 'Thanh toan ' || lower(ref), ref);
  if result <> 'confirmed' then raise exception '7: %', result; end if;
  select sum(total_vnd) into v_sum from public.orders
  where id in (o1, o2) and payment_status = 'paid' and payment_confirmation_source = 'sepay'
    and payment_confirmed_by = cashier and counter_payment_method = 'bank_transfer' and promotion_code = 'GIAM10';
  if v_sum is distinct from 117000 then raise exception '7: paid total %', v_sum; end if;
  if (select usage_count from public.store_promotions where store_id = store and code = 'GIAM10') <> 1 then raise exception '7: coupon use'; end if;
  if (select status from public.table_bill_payment_requests where payment_reference = ref) <> 'paid' then raise exception '7: request not paid'; end if;
  -- The cashier's shift counts it as a transfer.
  if (select transfer_vnd from public.cash_shift_totals(store, cashier, now() - interval '1 hour', now() + interval '1 hour')) <> 117000 then
    raise exception '7: shift total';
  end if;

  -- 8. SePay sends the same transaction again; a second transfer to a paid bill changes nothing.
  if public.process_sepay_table_bill_transfer(store, 'tbs-3', '0011223344', 117000, ref, ref) <> 'duplicate' then raise exception '8: duplicate'; end if;
  if public.process_sepay_table_bill_transfer(store, 'tbs-4', '0011223344', 117000, ref, ref) <> 'already_paid' then raise exception '8: already paid'; end if;
  if (select usage_count from public.store_promotions where store_id = store and code = 'GIAM10') <> 1 then raise exception '8: coupon used again'; end if;

  -- 9. A round added after the QR: the transfer does not close the bill.
  perform set_config('request.jwt.claims', '{}', true);
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 2)));
  select id into strict o3 from public.orders where public_code = r ->> 'public_code';
  perform set_config('request.jwt.claims', owner_claims, true);
  perform public.store_update_order_status(store, o3, 'confirmed');
  req3 := public.store_request_table_bill_transfer(store, table_a, array[o3]);
  if (req3 ->> 'amount_vnd')::bigint <> 60000 then raise exception '9: %', req3; end if;
  perform set_config('request.jwt.claims', '{}', true);
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', noodles, 'quantity', 1)));
  select id into strict o4 from public.orders where public_code = r ->> 'public_code';
  perform set_config('request.jwt.claims', owner_claims, true);
  perform public.store_update_order_status(store, o4, 'confirmed');
  -- The owner shows the QR again for the whole bill: the first request is replaced.
  req := public.store_request_table_bill_transfer(store, table_a, array[o3, o4]);
  if (req ->> 'amount_vnd')::bigint <> 110000
    or (select status from public.table_bill_payment_requests where id = (req3 ->> 'request_id')::uuid) <> 'replaced' then
    raise exception '9: replace %', req;
  end if;
  perform set_config('request.jwt.claims', '{}', true);
  -- The guest still pays the old QR (60 000 for o3 alone): o3 alone is still a valid bill, so it closes.
  result := public.process_sepay_table_bill_transfer(store, 'tbs-5', '0011223344', 60000, req3 ->> 'payment_reference', req3 ->> 'payment_reference');
  if result <> 'confirmed' or (select payment_status from public.orders where id = o3) <> 'paid'
    or (select payment_status from public.orders where id = o4) <> 'unpaid' then
    raise exception '9: old QR %', result;
  end if;
  -- The new QR now names a round already paid: the bill changed, nothing more is closed.
  result := public.process_sepay_table_bill_transfer(store, 'tbs-6', '0011223344', 110000, req ->> 'payment_reference', req ->> 'payment_reference');
  if result <> 'table_bill_changed' or (select payment_status from public.orders where id = o4) <> 'unpaid'
    or (select review_reason from public.table_bill_payment_requests where id = (req ->> 'request_id')::uuid) <> 'table_bill_changed' then
    raise exception '9: changed bill %', result;
  end if;
  -- Unknown reference: recorded, nothing else.
  if public.process_sepay_table_bill_transfer(store, 'tbs-7', '0011223344', 50000, 'x', 'GB0000000000000000') <> 'unmatched' then raise exception '10: unknown'; end if;
  if (select count(*) from public.bank_transfer_webhook_events where store_id = store) <> 7 then raise exception '10: events'; end if;
end $$;

select 'table_bill_sepay: all checks passed' as result;
rollback;
