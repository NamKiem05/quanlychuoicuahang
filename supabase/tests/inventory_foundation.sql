-- Ingredient inventory, phase 1 (202612230003). Test database only: everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/inventory_foundation.sql
begin;
do $test$
declare
  owner_id uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  kitchen_id uuid := gen_random_uuid();
  cashier_id uuid := gen_random_uuid();
  shop uuid; other_shop uuid;
  chicken uuid; egg uuid; oil uuid; salt uuid; kitchen_item uuid;
  receipt1 uuid; receipt2 uuid; issue1 uuid; issue_again uuid; count1 uuid;
  key1 uuid := gen_random_uuid();
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  r jsonb;
  q numeric; v numeric;
  n integer;
begin
  -- Grants: the browser reads and writes nothing directly.
  if has_table_privilege('authenticated', 'public.inventory_transactions', 'select')
    or has_table_privilege('authenticated', 'public.inventory_balances', 'update')
    or has_table_privilege('authenticated', 'public.inventory_ingredients', 'insert')
    or has_function_privilege('authenticated', 'public.inventory_post(uuid,uuid,uuid,text,uuid,uuid,date,numeric,numeric,date)', 'execute')
    or has_function_privilege('anon', 'public.inventory_overview(uuid)', 'execute') then
    raise exception 'invalid grants';
  end if;
  if not ('inventory.manage' = any (public.store_role_permissions('kitchen')))
    or not ('inventory.manage' = any (public.store_role_permissions('manager')))
    or 'inventory.manage' = any (public.store_role_permissions('cashier')) then
    raise exception 'role permissions';
  end if;

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  select u, u::text || '@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'
  from unnest(array[owner_id, other_owner, manager_id, kitchen_id, cashier_id]) u;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (owner_id, 'Inventory test', 'inventory-' || owner_id, 'active', true) returning id into shop;
  insert into public.store_members (store_id, user_id, role) values (shop, owner_id, 'owner');
  insert into public.store_members (store_id, user_id, role, staff_role) values
    (shop, manager_id, 'staff', 'manager'), (shop, kitchen_id, 'staff', 'kitchen'), (shop, cashier_id, 'staff', 'cashier');
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (other_owner, 'Other inventory', 'other-inventory-' || other_owner, 'active', true) returning id into other_shop;
  insert into public.store_members (store_id, user_id, role) values (other_shop, other_owner, 'owner');

  -- 1. Ingredients: a code is given when empty; units and the reference price.
  r := public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Thịt gà', 'category', 'Thịt', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000', 'reference_price', '120000', 'min_stock', '2000'));
  chicken := (r ->> 'id')::uuid;
  if (select code from public.inventory_ingredients where id = chicken) <> 'NL0001' then raise exception 'auto code'; end if;
  egg := (public.inventory_save_ingredient(shop, null, jsonb_build_object('code', 'trung-ga', 'name', 'Trứng gà', 'category', 'Trứng',
    'base_unit', 'quả')) ->> 'id')::uuid;
  if (select code from public.inventory_ingredients where id = egg) <> 'TRUNG-GA' then raise exception 'code cleaned'; end if;
  oil := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Dầu ăn', 'base_unit', 'ml',
    'purchase_unit', 'can 5 lít', 'purchase_factor', '5000')) ->> 'id')::uuid;
  salt := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Muối', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000', 'reference_price', '10000')) ->> 'id')::uuid;
  begin
    perform public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'thịt gà ', 'base_unit', 'g'));
    raise exception 'duplicate name';
  exception when unique_violation then null; end;
  begin
    perform public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Sai đơn vị', 'base_unit', 'g', 'purchase_unit', 'kg'));
    raise exception 'unit without factor';
  exception when invalid_parameter_value then null; end;

  -- 2. Kitchen staff create ingredients but cannot set prices nor see costs.
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  kitchen_item := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Hành lá', 'base_unit', 'g',
    'reference_price', '99999')) ->> 'id')::uuid;
  if (select reference_price_vnd from public.inventory_ingredients where id = kitchen_item) is not null then raise exception 'kitchen set a price'; end if;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);

  -- 3. Receipt: 5 kg chicken at 120.000/kg and 30 eggs at 3.000, shipping 30.000 shared by amount.
  receipt1 := public.inventory_save_receipt(shop, null, key1, jsonb_build_object('received_on', today::text, 'shipping_fee', '30000'),
    jsonb_build_array(
      jsonb_build_object('ingredient_id', chicken, 'unit', 'purchase', 'quantity', '5', 'unit_price', '120000', 'expiry_date', (today + 2)::text),
      jsonb_build_object('ingredient_id', egg, 'unit', 'base', 'quantity', '30', 'unit_price', '3000')));
  if public.inventory_save_receipt(shop, null, key1, jsonb_build_object('received_on', today::text), '[]'::jsonb) <> receipt1 then
    raise exception 'receipt key not idempotent';
  end if;
  if exists (select 1 from public.inventory_transactions where source_id = receipt1) then raise exception 'draft posted'; end if;
  r := public.inventory_confirm_receipt(shop, receipt1);
  r := public.inventory_confirm_receipt(shop, receipt1);
  if not (r ->> 'already')::boolean then raise exception 'second confirm'; end if;
  if (select count(*) from public.inventory_transactions where source_id = receipt1) <> 2 then raise exception 'receipt posted twice'; end if;
  select qty, value into q, v from public.inventory_balances where ingredient_id = chicken;
  if q <> 5000 or v <> 626086.96 then raise exception 'chicken balance % / %', q, v; end if;
  select qty, value into q, v from public.inventory_balances where ingredient_id = egg;
  if q <> 30 or v <> 93913.04 then raise exception 'egg balance % / %', q, v; end if;
  if (select total_vnd from public.inventory_receipts where id = receipt1) <> 720000 then raise exception 'receipt total'; end if;
  if (select reference_price_vnd from public.inventory_ingredients where id = egg) <> 3000 then raise exception 'egg reference price'; end if;
  if not exists (select 1 from public.inventory_price_history where ingredient_id = egg and source = 'receipt' and receipt_id = receipt1) then
    raise exception 'price history from receipt';
  end if;
  -- A confirmed receipt is frozen.
  begin
    perform public.inventory_save_receipt(shop, receipt1, null, jsonb_build_object('received_on', today::text),
      jsonb_build_array(jsonb_build_object('ingredient_id', egg, 'quantity', '1', 'unit_price', '1')));
    raise exception 'confirmed receipt edited';
  exception when object_not_in_prerequisite_state then null; end;
  begin
    update public.inventory_receipt_lines set quantity = 1 where receipt_id = receipt1;
    raise exception 'confirmed line edited';
  exception when object_not_in_prerequisite_state then null; end;
  begin
    perform public.inventory_cancel_receipt(shop, receipt1);
    raise exception 'confirmed receipt cancelled';
  exception when object_not_in_prerequisite_state then null; end;

  -- 4. Moving weighted average: 2 kg more at 150.000/kg.
  receipt2 := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text),
    jsonb_build_array(jsonb_build_object('ingredient_id', chicken, 'unit', 'purchase', 'quantity', '2', 'unit_price', '150000')));
  perform public.inventory_confirm_receipt(shop, receipt2);
  select qty, value into q, v from public.inventory_balances where ingredient_id = chicken;
  if q <> 7000 or v <> 926086.96 then raise exception 'average balance % / %', q, v; end if;
  if (select reference_price_vnd from public.inventory_ingredients where id = chicken) <> 150000 then raise exception 'chicken reference price'; end if;

  -- 5. Issue 1,5 kg spoiled at the average cost; the lot expiring first is used.
  issue1 := public.inventory_create_issue(shop, key1, jsonb_build_object('kind', 'spoiled', 'reason', 'Thịt để quá lâu', 'issued_on', today::text),
    jsonb_build_array(jsonb_build_object('ingredient_id', chicken, 'unit', 'purchase', 'quantity', '1.5')));
  issue_again := public.inventory_create_issue(shop, key1, jsonb_build_object('kind', 'spoiled', 'reason', 'Gửi lại', 'issued_on', today::text),
    jsonb_build_array(jsonb_build_object('ingredient_id', chicken, 'unit', 'purchase', 'quantity', '1.5')));
  if issue_again <> issue1 then raise exception 'issue key not idempotent'; end if;
  if (select count(*) from public.inventory_transactions where source_id = issue1) <> 1 then raise exception 'issue posted twice'; end if;
  select unit_cost, value into q, v from public.inventory_issue_lines where issue_id = issue1;
  if q <> 132.2981 or v <> 198447.2057 then raise exception 'issue cost % / %', q, v; end if;
  select qty, value into q, v from public.inventory_balances where ingredient_id = chicken;
  if q <> 5500 or v <> 727639.7543 then raise exception 'balance after issue % / %', q, v; end if;
  if (select qty_remaining from public.inventory_lots where ingredient_id = chicken and expiry_date = today + 2) <> 3500 then
    raise exception 'nearest expiry lot not used first';
  end if;

  -- 6. Not enough stock: the whole issue is refused, nothing moves.
  n := (select count(*) from public.inventory_transactions where store_id = shop);
  begin
    perform public.inventory_create_issue(shop, gen_random_uuid(), jsonb_build_object('kind', 'internal_use', 'reason', 'Thử quá số', 'issued_on', today::text),
      jsonb_build_array(jsonb_build_object('ingredient_id', egg, 'quantity', '1'),
        jsonb_build_object('ingredient_id', chicken, 'unit', 'purchase', 'quantity', '10')));
    raise exception 'issued more than stock';
  exception when sqlstate 'P0004' then null; end;
  if (select count(*) from public.inventory_transactions where store_id = shop) <> n
    or (select qty from public.inventory_balances where ingredient_id = egg) <> 30 then
    raise exception 'partial issue kept';
  end if;

  -- 7. Stock-take: chicken 5.400 g (-100), eggs 32 (+2 at the average), salt 500 g from empty (reference
  --    price 10.000/kg = 10 đ/g: opening stock), oil not counted.
  count1 := public.inventory_start_count(shop, key1, null, 'Kiểm cuối ngày');
  perform public.inventory_save_count(shop, count1, today, jsonb_build_array(
    jsonb_build_object('ingredient_id', chicken, 'counted_qty', '5400'),
    jsonb_build_object('ingredient_id', egg, 'counted_qty', '32'),
    jsonb_build_object('ingredient_id', salt, 'counted_qty', '500')));
  r := public.inventory_confirm_count(shop, count1);
  if (r ->> 'changed')::integer <> 3 then raise exception 'count changes %', r; end if;
  if not (public.inventory_confirm_count(shop, count1) ->> 'already')::boolean then raise exception 'count confirmed twice'; end if;
  if (select qty from public.inventory_balances where ingredient_id = chicken) <> 5400 then raise exception 'count chicken'; end if;
  select qty, value into q, v from public.inventory_balances where ingredient_id = egg;
  if q <> 32 or v <> 100173.9093 then raise exception 'count egg % / %', q, v; end if;
  select qty, value into q, v from public.inventory_balances where ingredient_id = salt;
  if q <> 500 or v <> 5000 then raise exception 'opening salt % / %', q, v; end if;
  if exists (select 1 from public.inventory_balances where ingredient_id = oil and qty <> 0) then raise exception 'uncounted moved'; end if;
  begin
    perform public.inventory_save_count(shop, count1, today, '[]'::jsonb);
    raise exception 'confirmed count edited';
  exception when object_not_in_prerequisite_state then null; end;

  -- 8. Balances, ledger and lots agree.
  r := public.inventory_reconcile(shop);
  if jsonb_array_length(r -> 'mismatches') <> 0 then raise exception 'reconcile %', r; end if;
  -- The ledger cannot be edited.
  begin
    update public.inventory_transactions set qty_delta = 1 where store_id = shop;
    raise exception 'ledger edited';
  exception when insufficient_privilege then null; end;

  -- 9. Who sees what: the manager uses the stock, the kitchen sees quantities without money,
  --    the cashier and another store's owner see nothing.
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  r := public.inventory_ingredients_list(shop, null, null, 'active', 50, 0);
  if (r ->> 'total')::integer <> 5 or (r ->> 'can_see_cost')::boolean then raise exception 'manager list %', r ->> 'total'; end if;
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  r := public.inventory_ingredient(shop, chicken);
  if (r ->> 'qty')::numeric <> 5400 or r ->> 'average_cost' is not null or r ->> 'value' is not null or r -> 'prices' <> 'null'::jsonb then
    raise exception 'kitchen sees money';
  end if;
  begin
    perform public.inventory_reconcile(shop);
    raise exception 'kitchen reconciled';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', cashier_id::text, true);
  begin
    perform public.inventory_overview(shop);
    raise exception 'cashier read stock';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  begin
    perform public.inventory_ingredients_list(shop, null, null, null, 10, 0);
    raise exception 'other owner read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_create_issue(shop, gen_random_uuid(), jsonb_build_object('kind', 'disposal', 'reason', 'Không có quyền', 'issued_on', today::text),
      jsonb_build_array(jsonb_build_object('ingredient_id', egg, 'quantity', '1')));
    raise exception 'other owner issued';
  exception when insufficient_privilege then null; end;
  -- Another store's ingredient cannot be put on this store's documents.
  begin
    perform public.inventory_save_receipt(other_shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text),
      jsonb_build_array(jsonb_build_object('ingredient_id', egg, 'quantity', '1', 'unit_price', '1')));
    raise exception 'cross-store ingredient';
  exception when invalid_parameter_value then null; end;

  -- 10. Plus has the feature, Basic does not; the check goes through the plan feature.
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  if not exists (select 1 from public.service_plans where code = 'plus' and 'inventory' = any (features))
    or exists (select 1 from public.service_plans where code = 'basic' and 'inventory' = any (features)) then
    raise exception 'plan features';
  end if;
  if position('merchant_plan_has_feature' in pg_get_functiondef('public.inventory_can_use(uuid)'::regprocedure)) = 0 then
    raise exception 'plan not checked';
  end if;

  -- 11. Overview and ledger list.
  r := public.inventory_overview(shop);
  if (r ->> 'out')::integer <> 2 or (r ->> 'expiring')::integer <> 1 then raise exception 'overview %', r; end if;
  r := public.inventory_transactions_list(shop, today - 1, today, null, null, 50, 0);
  if (r ->> 'total')::integer <> 7 then raise exception 'ledger rows %', r ->> 'total'; end if;

  -- 12. Image policies read the object path.
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'store_ingredient_images_%' and coalesce(with_check, qual) like '%foldername(objects.name)%') <> 3 then
    raise exception 'image policies';
  end if;
end $test$;
select 'inventory_foundation: all checks passed';
rollback;
