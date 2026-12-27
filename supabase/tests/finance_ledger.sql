-- Profit management ledger (202612230001). Test database only: everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/finance_ledger.sql
begin;
do $test$
declare
  owner_id uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  shop uuid; other_shop uuid;
  slug_value text := 'finance-' || owner_id;
  dish_a uuid; dish_b uuid;
  lines jsonb;
  result jsonb;
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid;
  code1 text; code3 text; code4 text;
  n_before integer; n_after integer;
  v bigint; s jsonb;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  key1 uuid := gen_random_uuid();
begin
  -- Grants: nothing finance is readable or writable directly by the browser.
  if has_table_privilege('authenticated', 'public.financial_entries', 'select')
    or has_table_privilege('authenticated', 'public.store_expenses', 'select')
    or has_table_privilege('authenticated', 'public.product_costs', 'insert')
    or has_table_privilege('authenticated', 'public.order_adjustments', 'insert')
    or has_function_privilege('anon', 'public.finance_summary(uuid,date,date)', 'execute')
    or has_function_privilege('authenticated', 'public.finance_post_order(uuid,timestamptz,boolean)', 'execute') then
    raise exception 'invalid grants';
  end if;

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  select u, u::text || '@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'
  from unnest(array[owner_id, other_owner, manager_id]) u;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (owner_id, 'Finance test', slug_value, 'active', true) returning id into shop;
  insert into public.store_members (store_id, user_id, role) values (shop, owner_id, 'owner');
  insert into public.store_members (store_id, user_id, role, staff_role) values (shop, manager_id, 'staff', 'manager');
  insert into public.products (store_id, name, slug, price_vnd, status)
  values (shop, 'Gà rán', 'ga-ran', 45000, 'active') returning id into dish_a;
  insert into public.products (store_id, name, slug, price_vnd, status)
  values (shop, 'Trà đào', 'tra-dao', 30000, 'active') returning id into dish_b;
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (other_owner, 'Other finance', 'other-finance-' || other_owner, 'active', true) returning id into other_shop;
  insert into public.store_members (store_id, user_id, role) values (other_shop, other_owner, 'owner');

  if not public.finance_can_access(shop) then raise exception 'owner has no finance access'; end if;

  -- Cost: typed costs are gone since 202612260008 (the cost comes from the recipe). The ledger is tested
  -- here with a cost set straight in product_costs, as a recipe would write it.
  begin
    perform public.finance_set_product_costs(shop, jsonb_build_array(jsonb_build_object('product_id', dish_a, 'unit_cost_vnd', 22000)));
    raise exception 'typed cost accepted';
  exception when invalid_parameter_value then null; end;
  insert into public.product_costs (product_id, store_id, unit_cost_vnd, method) values (dish_a, shop, 22000, 'recipe');
  if (select count(*) from public.product_cost_history where product_id = dish_a) <> 1 then raise exception 'cost history'; end if;
  -- Another store is refused before anything else.
  begin
    perform public.finance_set_product_costs(other_shop, jsonb_build_array(jsonb_build_object('product_id', dish_a, 'unit_cost_vnd', 1)));
    raise exception 'cross-store cost';
  exception when insufficient_privilege then null; end;

  lines := jsonb_build_array(jsonb_build_object('product_id', dish_a, 'quantity', 2), jsonb_build_object('product_id', dish_b, 'quantity', 1));

  -- 1. Creating and confirming an order records nothing; completing a cash order records it once.
  result := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', lines, 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id, public_code into strict o1, code1 from public.orders where public_code = result ->> 'public_code';
  update public.orders set status = 'confirmed' where id = o1;
  if exists (select 1 from public.financial_entries where order_id = o1) then raise exception 'recorded before completion'; end if;
  update public.orders set status = 'completed' where id = o1;
  if (select payment_status from public.orders where id = o1) <> 'paid' then raise exception 'cash not paid on completion'; end if;
  select coalesce(sum(gross_vnd - discount_vnd - refund_vnd + delivery_fee_vnd), 0) into v from public.financial_entries where order_id = o1;
  if v <> 120000 then raise exception 'revenue % <> 120000', v; end if;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o1) <> 44000 then raise exception 'cost snapshot'; end if;
  if (select sum(uncosted_qty) from public.financial_entries where order_id = o1) <> 1 then raise exception 'uncosted count'; end if;
  if (select sum(order_count) from public.financial_entries where order_id = o1) <> 1 then raise exception 'order count'; end if;

  -- 8. Repeated updates write nothing more (idempotency).
  select count(*) into n_before from public.financial_entries where order_id = o1;
  update public.orders set status = 'completed', payment_status = 'paid' where id = o1;
  update public.orders set payment_status = 'paid' where id = o1;
  perform public.finance_post_order(o1);
  perform public.finance_post_order(o1);
  select count(*) into n_after from public.financial_entries where order_id = o1;
  if n_after <> n_before then raise exception 'duplicate rows: % -> %', n_before, n_after; end if;

  -- 2. A cancelled order is never recorded.
  result := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', lines, 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o2 from public.orders where public_code = result ->> 'public_code';
  update public.orders set status = 'cancelled' where id = o2;
  if exists (select 1 from public.financial_entries where order_id = o2) then raise exception 'cancelled order recorded'; end if;

  -- 4. Paid first (as an online payment is), recorded only once completed.
  result := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', lines, 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id, public_code into strict o3, code3 from public.orders where public_code = result ->> 'public_code';
  update public.orders set payment_status = 'paid', payment_confirmed_at = now() where id = o3;
  if exists (select 1 from public.financial_entries where order_id = o3) then raise exception 'paid but not completed recorded'; end if;
  update public.orders set status = 'completed' where id = o3;
  if (select sum(order_count) from public.financial_entries where order_id = o3) <> 1 then raise exception 'online order not recorded'; end if;

  -- 5. Promotion code: the discount is the store's and is shared between the dish lines.
  insert into public.store_promotions (store_id, code, discount_type, discount_value, minimum_subtotal_vnd, is_active)
  values (shop, 'GIAM20K', 'fixed', 20000, 0, true);
  result := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', lines, 'cash_on_pickup', 'pickup', '', null, null, '', 'GIAM20K');
  select id, public_code into strict o4, code4 from public.orders where public_code = result ->> 'public_code';
  if (select discount_vnd from public.orders where id = o4) <> 20000 then raise exception 'promotion not applied'; end if;
  update public.orders set status = 'completed' where id = o4;
  if (select sum(discount_vnd) from public.financial_entries where order_id = o4) <> 20000 then raise exception 'discount total'; end if;
  if (select sum(gross_vnd - discount_vnd - refund_vnd + delivery_fee_vnd) from public.financial_entries where order_id = o4) <> 100000 then
    raise exception 'discounted revenue';
  end if;
  if exists (select 1 from public.financial_entries where order_id = o4 and line = 'item' and discount_vnd < 0) then raise exception 'negative share'; end if;

  -- 7. Partial refund, the same request twice, and a refund above the total.
  -- Receipt photos (202612270002): every refund needs one, never reused.
  insert into storage.objects (bucket_id, name) values ('store-refund-receipts', shop || '/00000000-0000-4000-8000-0000000000f1.webp'),
    ('store-refund-receipts', shop || '/00000000-0000-4000-8000-0000000000f2.webp');
  begin
    perform public.finance_record_refund(shop, code4, 10000, 'Không có ảnh', gen_random_uuid(), null);
    raise exception 'refund without receipt accepted';
  exception when invalid_parameter_value then null; end;
  result := public.finance_record_refund(shop, code4, 10000, 'Món giao thiếu', key1, shop || '/00000000-0000-4000-8000-0000000000f1.webp');
  result := public.finance_record_refund(shop, code4, 10000, 'Món giao thiếu', key1, shop || '/00000000-0000-4000-8000-0000000000f1.webp');
  if (result ->> 'duplicate')::boolean is not true then raise exception 'duplicate refund not detected'; end if;
  if (select sum(gross_vnd - discount_vnd - refund_vnd + delivery_fee_vnd) from public.financial_entries where order_id = o4) <> 90000 then
    raise exception 'partial refund';
  end if;
  begin
    perform public.finance_record_refund(shop, code4, 90001, 'Quá số tiền', gen_random_uuid(), null);
    raise exception 'refund above total accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.finance_record_refund(shop, (select public_code from public.orders where id = o2), 1000, 'Đơn đã hủy', gen_random_uuid(), null);
    raise exception 'refund on cancelled order accepted';
  exception when invalid_parameter_value then null; end;
  -- 6. Full refund: no revenue left, the cost stays (the food was made).
  begin
    perform public.finance_record_refund(shop, code4, 90000, 'Ảnh đã dùng', gen_random_uuid(), shop || '/00000000-0000-4000-8000-0000000000f1.webp');
    raise exception 'receipt reused';
  exception when invalid_parameter_value then null; end;
  perform public.finance_record_refund(shop, code4, 90000, 'Khách trả lại', gen_random_uuid(), shop || '/00000000-0000-4000-8000-0000000000f2.webp');
  if (select sum(gross_vnd - discount_vnd - refund_vnd + delivery_fee_vnd) from public.financial_entries where order_id = o4) <> 0 then
    raise exception 'full refund';
  end if;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o4) <> 44000 then raise exception 'cost after refund'; end if;

  -- A completed order moved back to cancelled is reversed, not deleted.
  update public.orders set status = 'cancelled' where id = o3;
  if (select sum(gross_vnd - discount_vnd - refund_vnd + delivery_fee_vnd) from public.financial_entries where order_id = o3) <> 0
    or (select sum(order_count) from public.financial_entries where order_id = o3) <> 0
    or not exists (select 1 from public.financial_entries where order_id = o3 and reason = 'reverse') then
    raise exception 'reversal';
  end if;

  -- 9. A new cost applies to new sales only; filling a missing cost keeps the original day.
  insert into public.product_costs (product_id, store_id, unit_cost_vnd, method) values (dish_a, shop, 25000, 'recipe'), (dish_b, shop, 12000, 'recipe')
  on conflict (product_id) do update set unit_cost_vnd = excluded.unit_cost_vnd;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o1) <> 44000 then raise exception 'past cost changed'; end if;
  result := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', lines, 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o5 from public.orders where public_code = result ->> 'public_code';
  update public.orders set status = 'completed' where id = o5;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o5) <> 62000 then raise exception 'new cost not used'; end if;
  if public.finance_fill_missing_costs(shop) < 1 then raise exception 'missing costs not filled'; end if;
  if (select sum(uncosted_qty) from public.financial_entries where order_id = o1) <> 0
    or (select sum(cost_vnd) from public.financial_entries where order_id = o1) <> 56000 then
    raise exception 'fill missing cost';
  end if;
  if exists (select 1 from public.financial_entries e where e.order_id = o1 and e.reason = 'cost_fill'
    and e.business_date <> (select min(business_date) from public.financial_entries where order_id = o1)) then
    raise exception 'cost fill not dated on the sale day';
  end if;

  -- 10. Expenses.
  result := public.finance_save_expense(shop, null, 'Tiền điện tháng 12', 300000, 'utilities', today, '', null);
  begin
    perform public.finance_save_expense(shop, null, 'Sai danh mục', 1000, 'gifts', today, '', null);
    raise exception 'unknown category accepted';
  exception when check_violation then null; end;
  begin
    perform public.finance_save_expense(shop, null, 'Ảnh lạ', 1000, 'other', today, '', other_shop::text || '/' || gen_random_uuid()::text || '.jpg');
    raise exception 'foreign receipt accepted';
  exception when invalid_parameter_value then null; end;

  -- Summary: o1 120000 + o4 0 + o5 120000 (o3 reversed); cost 56000 + 56000 (o4 filled too) + 62000.
  s := public.finance_summary(shop, today - 1, today);
  if (s -> 'totals' ->> 'revenue')::bigint <> 240000 then raise exception 'summary revenue %', s -> 'totals' ->> 'revenue'; end if;
  if (s -> 'totals' ->> 'cost')::bigint <> 174000 then raise exception 'summary cost %', s -> 'totals' ->> 'cost'; end if;
  if (s -> 'totals' ->> 'orders')::integer <> 3 then raise exception 'summary orders %', s -> 'totals' ->> 'orders'; end if;
  if (s ->> 'expenses')::bigint <> 300000 then raise exception 'summary expenses'; end if;
  if (select sum((x ->> 'revenue')::bigint) from jsonb_array_elements(s -> 'series') x) <> 240000 then raise exception 'series total'; end if;
  s := public.finance_dishes(shop, today - 1, today, 'profit_desc', 50, 0);
  if (s ->> 'total')::integer <> 2 then raise exception 'dish count'; end if;
  if (select sum((x ->> 'revenue')::bigint) from jsonb_array_elements(s -> 'rows') x) + 0 <> 240000 then raise exception 'dish revenue'; end if;

  -- 13. Reconciliation finds nothing; a lost posting is found and repaired.
  s := public.finance_reconcile(shop, today - 1, today, false);
  if jsonb_array_length(s -> 'mismatches') <> 0 then raise exception 'unexpected mismatch %', s; end if;
  alter table public.financial_entries disable trigger financial_entries_immutable;
  delete from public.financial_entries where order_id = o5;
  alter table public.financial_entries enable trigger financial_entries_immutable;
  s := public.finance_reconcile(shop, today - 1, today, false);
  if jsonb_array_length(s -> 'mismatches') <> 1 then raise exception 'lost posting not found'; end if;
  s := public.finance_reconcile(shop, today - 1, today, true);
  if jsonb_array_length(s -> 'mismatches') <> 0 or (s ->> 'fixed')::integer <> 1 then raise exception 'repair %', s; end if;

  -- 12. Ledger rows cannot be changed.
  begin
    update public.financial_entries set gross_vnd = 0 where order_id = o1;
    raise exception 'ledger updated';
  exception when insufficient_privilege then null; end;

  -- 11. Another owner and a manager of this store cannot read or write it.
  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  begin
    perform public.finance_summary(shop, today, today);
    raise exception 'other owner read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.finance_record_refund(shop, code1, 1000, 'Không có quyền', gen_random_uuid(), null);
    raise exception 'other owner refund';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  begin
    perform public.finance_save_expense(shop, null, 'Quản lý thêm', 1000, 'other', today, '', null);
    raise exception 'manager wrote';
  exception when insufficient_privilege then null; end;
  begin
    perform public.finance_dishes(shop, today, today, 'profit_desc', 10, 0);
    raise exception 'manager read';
  exception when insufficient_privilege then null; end;

  -- 12. Receipt storage policies read the object's path (objects.name), not stores.name (fixed in
  -- 202612230002). An upload cannot be simulated here: the live-session policy needs a real login.
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'store_finance_receipts_%'
      and coalesce(with_check, qual) like '%foldername(objects.name)%') <> 3 then
    raise exception 'receipt policies do not read the object path';
  end if;
end $test$;
select 'finance_ledger: all checks passed';
rollback;
