-- Ingredient inventory, phase 3b: warehouses and transfers (202612240003). Test database only: rolled back.
-- Run: supabase db query --remote -f supabase/tests/inventory_warehouses.sql
begin;
do $test$
declare
  owner_id uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  kitchen_id uuid := gen_random_uuid();
  slug_value text := 'wh-' || replace(gen_random_uuid()::text, '-', '');
  shop uuid; other_shop uuid;
  main_wh uuid; bar_wh uuid; spare_wh uuid; other_wh uuid;
  beef uuid; salt uuid;
  pho uuid;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  r jsonb;
  doc uuid; transfer uuid; count_id uuid;
  key uuid := gen_random_uuid();
  since timestamptz;
  o1 uuid;
  q numeric; v numeric;
begin
  -- Grants: tables only through functions; the warehouse picker is internal.
  if has_table_privilege('authenticated', 'public.inventory_transfers', 'select')
    or has_table_privilege('authenticated', 'public.inventory_transfer_lines', 'select')
    or has_function_privilege('authenticated', 'public.inventory_pick_warehouse(uuid,text)', 'execute')
    or has_function_privilege('anon', 'public.inventory_create_transfer(uuid,uuid,jsonb,jsonb)', 'execute')
    or has_function_privilege('anon', 'public.inventory_warehouses_list(uuid)', 'execute')
    or has_function_privilege('anon', 'public.inventory_save_warehouse(uuid,uuid,text)', 'execute')
    or has_function_privilege('anon', 'public.inventory_set_sales_deduct(uuid,boolean,uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.inventory_start_count(uuid,uuid,text,text,uuid)', 'execute') then
    raise exception 'invalid grants';
  end if;

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  select u, u::text || '@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'
  from unnest(array[owner_id, other_owner, kitchen_id]) u;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (owner_id, 'Warehouse test', slug_value, 'active', true) returning id into shop;
  insert into public.store_members (store_id, user_id, role) values (shop, owner_id, 'owner');
  insert into public.store_members (store_id, user_id, role, staff_role) values (shop, kitchen_id, 'staff', 'kitchen');
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Phở bò', 'pho-bo', 50000, 'active') returning id into pho;
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (other_owner, 'Other warehouse', 'other-wh-' || other_owner, 'active', true) returning id into other_shop;
  insert into public.store_members (store_id, user_id, role) values (other_shop, other_owner, 'owner');

  beef := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Thịt bò', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000')) ->> 'id')::uuid;
  salt := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Muối', 'base_unit', 'g')) ->> 'id')::uuid;
  select id into strict main_wh from public.inventory_warehouses where store_id = shop and is_default;

  -- 1. Only the owner manages warehouses; names are unique (case and spaces ignored); at most 5 in use.
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  begin
    perform public.inventory_save_warehouse(shop, null, 'Quầy bếp');
    raise exception 'kitchen added a warehouse';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  bar_wh := public.inventory_save_warehouse(shop, null, '  Quầy   bếp ');
  if (select name from public.inventory_warehouses where id = bar_wh) <> 'Quầy bếp' then raise exception 'name cleaned'; end if;
  begin
    perform public.inventory_save_warehouse(shop, null, 'QUẦY BẾP');
    raise exception 'duplicate name';
  exception when unique_violation then null; end;
  spare_wh := public.inventory_save_warehouse(shop, null, 'Kho phụ');
  perform public.inventory_save_warehouse(shop, null, 'Kho 4');
  perform public.inventory_save_warehouse(shop, null, 'Kho 5');
  begin
    perform public.inventory_save_warehouse(shop, null, 'Kho 6');
    raise exception 'sixth warehouse';
  exception when invalid_parameter_value then
    if sqlerrm <> 'warehouse limit' then raise; end if;
  end;
  perform public.inventory_save_warehouse(shop, spare_wh, 'Kho dự phòng');
  if (select name from public.inventory_warehouses where id = spare_wh) <> 'Kho dự phòng' then raise exception 'rename'; end if;
  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  other_wh := public.inventory_save_warehouse(other_shop, null, 'Kho khác');
  perform set_config('request.jwt.claim.sub', owner_id::text, true);

  -- 2. Receipts name their warehouse: main 1 kg beef at 200.000 (expires in 5 days), bar 500 g at 150.000.
  doc := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text), jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'unit', 'purchase', 'quantity', '1', 'unit_price', '200000', 'expiry_date', (today + 5)::text),
    jsonb_build_object('ingredient_id', salt, 'quantity', '1000', 'unit_price', '10')));
  perform public.inventory_confirm_receipt(shop, doc);
  doc := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text, 'warehouse_id', bar_wh),
    jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '500', 'unit_price', '300')));
  if (public.inventory_receipt(shop, doc) ->> 'warehouse') <> 'Quầy bếp' then raise exception 'receipt warehouse'; end if;
  perform public.inventory_confirm_receipt(shop, doc);
  begin
    perform public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text, 'warehouse_id', other_wh),
      jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '1', 'unit_price', '1')));
    raise exception 'receipt into another store warehouse';
  exception when invalid_parameter_value then
    if sqlerrm <> 'unknown warehouse' then raise; end if;
  end;
  select qty, value into q, v from public.inventory_balances where warehouse_id = bar_wh and ingredient_id = beef;
  if q <> 500 or v <> 150000 then raise exception 'bar beef % %', q, v; end if;

  -- 3. The kitchen transfers 300 g beef main → bar at the main average (200 đ/g = 60.000 đ).
  --    Main keeps 700 g / 140.000; bar has 800 g / 210.000; the new lot keeps the main lot's expiry.
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  transfer := public.inventory_create_transfer(shop, key, jsonb_build_object('from_warehouse_id', main_wh, 'to_warehouse_id', bar_wh,
    'transferred_on', today::text, 'note', 'Ca tối'), jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '300')));
  if public.inventory_create_transfer(shop, key, jsonb_build_object('from_warehouse_id', main_wh, 'to_warehouse_id', bar_wh,
    'transferred_on', today::text), jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '300'))) <> transfer then
    raise exception 'transfer key';
  end if;
  select qty, value into q, v from public.inventory_balances where warehouse_id = main_wh and ingredient_id = beef;
  if q <> 700 or v <> 140000 then raise exception 'main after transfer % %', q, v; end if;
  select qty, value into q, v from public.inventory_balances where warehouse_id = bar_wh and ingredient_id = beef;
  if q <> 800 or v <> 210000 then raise exception 'bar after transfer % %', q, v; end if;
  if (select count(*) from public.inventory_transactions where source_id = transfer) <> 2
    or (select sum(value_delta) from public.inventory_transactions where source_id = transfer) <> 0 then
    raise exception 'transfer ledger';
  end if;
  if (select expiry_date from public.inventory_lots where source_kind = 'transfer' and warehouse_id = bar_wh) <> today + 5 then
    raise exception 'transfer lot expiry';
  end if;
  r := public.inventory_transfer(shop, transfer);
  if r ->> 'from' <> 'Kho chính' or r ->> 'to' <> 'Quầy bếp' or r ->> 'value' is not null or r ->> 'code' <> 'DC0001'
    or (r -> 'lines' -> 0 ->> 'base_quantity')::numeric <> 300 then
    raise exception 'transfer for kitchen %', r;
  end if;

  -- 4. Refused: more than the source holds (nothing kept), the same warehouse, a missing or foreign warehouse.
  begin
    perform public.inventory_create_transfer(shop, gen_random_uuid(), jsonb_build_object('from_warehouse_id', main_wh, 'to_warehouse_id', bar_wh,
      'transferred_on', today::text), jsonb_build_array(jsonb_build_object('ingredient_id', salt, 'quantity', '10'),
      jsonb_build_object('ingredient_id', beef, 'quantity', '701')));
    raise exception 'transfer beyond stock';
  exception when sqlstate 'P0004' then null; end;
  if (select count(*) from public.inventory_transfers where store_id = shop) <> 1
    or (select qty from public.inventory_balances where warehouse_id = main_wh and ingredient_id = salt) <> 1000 then
    raise exception 'refused transfer left rows';
  end if;
  begin
    perform public.inventory_create_transfer(shop, gen_random_uuid(), jsonb_build_object('from_warehouse_id', bar_wh, 'to_warehouse_id', bar_wh,
      'transferred_on', today::text), jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '1')));
    raise exception 'same warehouse';
  exception when invalid_parameter_value then
    if sqlerrm <> 'same warehouse' then raise; end if;
  end;
  begin
    perform public.inventory_create_transfer(shop, gen_random_uuid(), jsonb_build_object('from_warehouse_id', main_wh, 'to_warehouse_id', other_wh,
      'transferred_on', today::text), jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '1')));
    raise exception 'foreign warehouse';
  exception when invalid_parameter_value then
    if sqlerrm <> 'unknown warehouse' then raise; end if;
  end;
  begin
    perform public.inventory_create_transfer(shop, gen_random_uuid(), jsonb_build_object('to_warehouse_id', bar_wh,
      'transferred_on', today::text), jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '1')));
    raise exception 'missing source';
  exception when invalid_parameter_value then
    if sqlerrm <> 'unknown warehouse' then raise; end if;
  end;
  begin
    update public.inventory_transfer_lines set quantity = 1 where transfer_id = transfer;
    raise exception 'transfer line edited';
  exception when insufficient_privilege then null; end;

  -- 5. An issue from the bar takes its own average (210.000 / 800 = 262,5 đ/g); main refuses more than its 700 g.
  doc := public.inventory_create_issue(shop, gen_random_uuid(), jsonb_build_object('kind', 'internal_use', 'reason', 'Bữa nhân viên',
    'issued_on', today::text, 'warehouse_id', bar_wh), jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '100')));
  if (select total_value from public.inventory_issues where id = doc) <> 26250
    or (select warehouse_id from public.inventory_issues where id = doc) <> bar_wh then
    raise exception 'bar issue';
  end if;
  begin
    perform public.inventory_create_issue(shop, gen_random_uuid(), jsonb_build_object('kind', 'spoiled', 'reason', 'Hỏng hết',
      'issued_on', today::text, 'warehouse_id', main_wh), jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '800')));
    raise exception 'main issue beyond stock';
  exception when sqlstate 'P0004' then null; end;

  -- 6. A stock-take of the bar sees the bar's 700 g; counting 650 takes 50 g out of the bar only.
  count_id := public.inventory_start_count(shop, gen_random_uuid(), null, 'Cuối ca', bar_wh);
  r := public.inventory_count(shop, count_id);
  if r ->> 'warehouse' <> 'Quầy bếp' or (select (x ->> 'system_qty')::numeric from jsonb_array_elements(r -> 'lines') x
      where x ->> 'ingredient_id' = beef::text) <> 700 then
    raise exception 'bar count sheet %', r;
  end if;
  perform public.inventory_save_count(shop, count_id, today, jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'counted_qty', '650')));
  perform public.inventory_confirm_count(shop, count_id);
  if (select qty from public.inventory_balances where warehouse_id = bar_wh and ingredient_id = beef) <> 650
    or (select qty from public.inventory_balances where warehouse_id = main_wh and ingredient_id = beef) <> 700 then
    raise exception 'bar count';
  end if;
  if (public.inventory_counts_list(shop, 10, 0) -> 'rows' -> 0 ->> 'warehouse') <> 'Quầy bếp' then raise exception 'count list warehouse'; end if;

  -- 7. Stock by warehouse: the list of one warehouse, the whole store, the pickers and the ingredient page.
  if (public.inventory_ingredients_list(shop, 'Thịt bò', null, 'all', 10, 0, bar_wh) -> 'rows' -> 0 ->> 'qty')::numeric <> 650
    or (public.inventory_ingredients_list(shop, 'Thịt bò', null, 'all', 10, 0) -> 'rows' -> 0 ->> 'qty')::numeric <> 1350 then
    raise exception 'list by warehouse';
  end if;
  begin
    perform public.inventory_ingredients_list(shop, null, null, 'all', 10, 0, other_wh);
    raise exception 'list of a foreign warehouse';
  exception when sqlstate 'P0002' then null; end;
  if ((select x from jsonb_array_elements(public.inventory_ingredient_options(shop)) x where x ->> 'id' = beef::text) -> 'stock' ->> bar_wh::text)::numeric <> 650 then
    raise exception 'options stock';
  end if;
  r := public.inventory_ingredient(shop, beef);
  if jsonb_array_length(r -> 'warehouses') <> 5 or (r -> 'warehouses' -> 0 ->> 'name') <> 'Kho chính'
    or (r -> 'warehouses' -> 0 ->> 'qty')::numeric <> 700 then
    raise exception 'ingredient warehouses %', r -> 'warehouses';
  end if;
  r := public.inventory_transactions_list(shop, today - 1, today, null, 'transfer', 50, 0);
  if (r ->> 'total')::integer <> 2 or not exists (select 1 from jsonb_array_elements(r -> 'rows') x
      where x ->> 'kind' = 'transfer_in' and x ->> 'warehouse' = 'Quầy bếp' and x ->> 'counterpart' = 'Kho chính' and x ->> 'document' = 'DC0001') then
    raise exception 'ledger transfer rows %', r;
  end if;
  if (public.inventory_transactions_list(shop, today - 1, today, null, null, 50, 0, bar_wh) ->> 'total')::integer <> 4 then
    raise exception 'ledger by warehouse';
  end if;

  -- 8. Sales take from the warehouse the owner picks; moving it keeps the start; reserved belongs to it.
  perform public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb,
    jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'quantity', '100')), null);
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  begin
    perform public.inventory_set_sales_deduct(shop, true, bar_wh);
    raise exception 'kitchen picked the sales warehouse';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  r := public.inventory_set_sales_deduct(shop, true, bar_wh);
  since := (r ->> 'since')::timestamptz;
  if (r ->> 'warehouse')::uuid <> bar_wh then raise exception 'sales warehouse %', r; end if;
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '',
    jsonb_build_array(jsonb_build_object('product_id', pho, 'quantity', 2)), 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o1 from public.orders where public_code = r ->> 'public_code';
  update public.orders set status = 'confirmed' where id = o1;
  if (public.inventory_ingredients_list(shop, 'Thịt bò', null, 'all', 10, 0, bar_wh) -> 'rows' -> 0 ->> 'reserved')::numeric <> 200
    or (public.inventory_ingredients_list(shop, 'Thịt bò', null, 'all', 10, 0, main_wh) -> 'rows' -> 0 ->> 'reserved')::numeric <> 0 then
    raise exception 'reserved by warehouse';
  end if;
  update public.orders set status = 'completed' where id = o1;
  if (select qty from public.inventory_balances where warehouse_id = bar_wh and ingredient_id = beef) <> 450
    or (select qty from public.inventory_balances where warehouse_id = main_wh and ingredient_id = beef) <> 700 then
    raise exception 'sale from the bar';
  end if;
  r := public.inventory_set_sales_deduct(shop, true, main_wh);
  if (r ->> 'warehouse')::uuid <> main_wh or (r ->> 'since')::timestamptz <> since
    or (select sales_since from public.inventory_warehouses where id = bar_wh) is not null then
    raise exception 'sales moved %', r;
  end if;
  if (public.inventory_overview(shop) -> 'sales' ->> 'warehouse') <> 'Kho chính' then raise exception 'overview sales warehouse'; end if;

  -- 9. Stopping a warehouse: not the default, not the sales one, not with stock or drafts; then nothing goes into it.
  begin
    perform public.inventory_set_warehouse_active(shop, main_wh, false);
    raise exception 'default stopped';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_set_warehouse_active(shop, bar_wh, false);
    raise exception 'warehouse with stock stopped';
  exception when invalid_parameter_value then
    if sqlerrm <> 'warehouse has stock' then raise; end if;
  end;
  doc := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text, 'warehouse_id', spare_wh),
    jsonb_build_array(jsonb_build_object('ingredient_id', salt, 'quantity', '5', 'unit_price', '10')));
  begin
    perform public.inventory_set_warehouse_active(shop, spare_wh, false);
    raise exception 'warehouse with a draft stopped';
  exception when invalid_parameter_value then
    if sqlerrm <> 'warehouse has drafts' then raise; end if;
  end;
  perform public.inventory_cancel_receipt(shop, doc);
  perform public.inventory_set_warehouse_active(shop, spare_wh, false);
  begin
    perform public.inventory_create_issue(shop, gen_random_uuid(), jsonb_build_object('kind', 'internal_use', 'reason', 'Thử kho ngừng',
      'issued_on', today::text, 'warehouse_id', spare_wh), jsonb_build_array(jsonb_build_object('ingredient_id', salt, 'quantity', '1')));
    raise exception 'issue from a stopped warehouse';
  exception when invalid_parameter_value then
    if sqlerrm <> 'unknown warehouse' then raise; end if;
  end;
  perform public.inventory_set_warehouse_active(shop, spare_wh, true);
  r := public.inventory_warehouses_list(shop);
  if (r ->> 'can_manage')::boolean is not true or jsonb_array_length(r -> 'rows') <> 5
    or (r -> 'rows' -> 0 ->> 'name') <> 'Kho chính' or not (r -> 'rows' -> 0 ->> 'sales')::boolean then
    raise exception 'warehouse list %', r;
  end if;

  -- 10. Money stays with the owner; another store sees nothing.
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  r := public.inventory_warehouses_list(shop);
  if (r ->> 'can_manage')::boolean or exists (select 1 from jsonb_array_elements(r -> 'rows') x where x ->> 'value' is not null) then
    raise exception 'kitchen warehouse list %', r;
  end if;
  if exists (select 1 from jsonb_array_elements(public.inventory_transfers_list(shop, null, null, 10, 0) -> 'rows') x where x ->> 'value' is not null) then
    raise exception 'kitchen sees transfer value';
  end if;
  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  begin
    perform public.inventory_transfer(shop, transfer);
    raise exception 'other store read a transfer';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_warehouses_list(shop);
    raise exception 'other store listed warehouses';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  if (public.inventory_transfers_list(shop, null, null, 10, 0) -> 'rows' -> 0 ->> 'value')::numeric <> 60000 then raise exception 'owner transfer value'; end if;

  -- 11. Reconciled, and in the owner's change log.
  r := public.inventory_reconcile(shop);
  if jsonb_array_length(r -> 'mismatches') <> 0 then raise exception 'reconcile %', r; end if;
  if not exists (select 1 from public.owner_data_changes(shop, 'inventory', null, null, 0, 100) c where c.table_name = 'inventory_transfers' and c.subject = 'DC0001') then
    raise exception 'transfer not in change log';
  end if;
end;
$test$;
rollback;
