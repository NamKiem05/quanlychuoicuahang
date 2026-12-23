-- Ingredient inventory, phase 3a: stock follows sales (202612240002). Test database only: rolled back.
-- Run: supabase db query --remote -f supabase/tests/inventory_sales.sql
begin;
do $test$
declare
  owner_id uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  kitchen_id uuid := gen_random_uuid();
  cashier_id uuid := gen_random_uuid();
  slug_value text := 'sales-' || replace(gen_random_uuid()::text, '-', '');
  shop uuid; other_shop uuid;
  pho uuid; ga uuid;
  beef uuid; noodle uuid; bone uuid;
  broth uuid;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  r jsonb;
  o2 uuid; o3 uuid; o4 uuid;
  sale uuid;
  receipt uuid;
  since timestamptz;
  n integer;
  q numeric; v numeric;
  -- A guest order of the given lines, then its id.
  lines jsonb;
begin
  -- Grants: tables only through functions; the posting helpers are internal.
  if has_table_privilege('authenticated', 'public.inventory_sales', 'select')
    or has_table_privilege('authenticated', 'public.inventory_sale_lines', 'select')
    or has_function_privilege('authenticated', 'public.inventory_post_sale(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.inventory_orders_usage(uuid[])', 'execute')
    or has_function_privilege('authenticated', 'public.inventory_reserved(uuid)', 'execute')
    or has_function_privilege('anon', 'public.inventory_sales_list(uuid,date,date,text,integer,integer)', 'execute')
    or has_function_privilege('anon', 'public.inventory_set_sales_deduct(uuid,boolean,uuid)', 'execute') then
    raise exception 'invalid grants';
  end if;

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  select u, u::text || '@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'
  from unnest(array[owner_id, other_owner, kitchen_id, cashier_id]) u;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (owner_id, 'Sales test', slug_value, 'active', true) returning id into shop;
  insert into public.store_members (store_id, user_id, role) values (shop, owner_id, 'owner');
  insert into public.store_members (store_id, user_id, role, staff_role) values
    (shop, kitchen_id, 'staff', 'kitchen'), (shop, cashier_id, 'staff', 'cashier');
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Phở bò', 'pho-bo', 50000, 'active') returning id into pho;
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Gà luộc', 'ga-luoc', 60000, 'active') returning id into ga;
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (other_owner, 'Other sales', 'other-sales-' || other_owner, 'active', true) returning id into other_shop;
  insert into public.store_members (store_id, user_id, role) values (other_shop, other_owner, 'owner');

  -- Stock: beef 1 kg at 200.000 (200 đ/g), bone 2 kg at 50.000/kg (50 đ/g); noodles none, 20.000/kg typed.
  beef := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Thịt bò', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000')) ->> 'id')::uuid;
  noodle := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Bánh phở', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000', 'reference_price', '20000')) ->> 'id')::uuid;
  bone := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Xương ống', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000')) ->> 'id')::uuid;
  receipt := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text), jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'unit', 'purchase', 'quantity', '1', 'unit_price', '200000'),
    jsonb_build_object('ingredient_id', bone, 'unit', 'purchase', 'quantity', '2', 'unit_price', '50000')));
  perform public.inventory_confirm_receipt(shop, receipt);

  -- Recipes: broth 2 kg bone → 10 lít; phở = 100 g beef (10% waste) + 200 g noodles + 0,5 lít broth. Gà has none.
  broth := (public.inventory_save_recipe(shop, null, null, gen_random_uuid(), jsonb_build_object('name', 'Nước dùng', 'yield_qty', '10', 'yield_unit', 'lít'),
    jsonb_build_array(jsonb_build_object('ingredient_id', bone, 'quantity', '2000')), null) ->> 'id')::uuid;
  perform public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb, jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'quantity', '100', 'waste_pct', '10'),
    jsonb_build_object('ingredient_id', noodle, 'quantity', '200'),
    jsonb_build_object('prep_id', broth, 'quantity', '0.5')), null);

  -- 1. Switched off: a completed order takes nothing.
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '',
    jsonb_build_array(jsonb_build_object('product_id', pho, 'quantity', 1)), 'cash_on_pickup', 'pickup', '', null, null, '', '');
  update public.orders set status = 'completed' where public_code = r ->> 'public_code';
  if exists (select 1 from public.inventory_sales where store_id = shop) then raise exception 'posted while off'; end if;

  -- 2. Only the owner turns it on; turning it on again keeps the first moment.
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  begin
    perform public.inventory_set_sales_deduct(shop, true);
    raise exception 'kitchen switched sales';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  since := (public.inventory_set_sales_deduct(shop, true) ->> 'since')::timestamptz;
  if since is null or (public.inventory_set_sales_deduct(shop, true) ->> 'since')::timestamptz <> since then raise exception 'switch on'; end if;

  -- 3. 2 phở + 1 gà being made: reserved 220 g beef, 400 g noodles, 200 g bone (0,5 lít × 2 = 1 lít = 1/10 of 2 kg).
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', jsonb_build_array(
    jsonb_build_object('product_id', pho, 'quantity', 2), jsonb_build_object('product_id', ga, 'quantity', 1)),
    'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o2 from public.orders where public_code = r ->> 'public_code';
  update public.orders set status = 'confirmed' where id = o2;
  if (select qty from public.inventory_reserved(shop) where ingredient_id = beef) <> 220
    or (select qty from public.inventory_reserved(shop) where ingredient_id = noodle) <> 400
    or (select qty from public.inventory_reserved(shop) where ingredient_id = bone) <> 200 then
    raise exception 'reserved %', (select jsonb_agg(x) from public.inventory_reserved(shop) x);
  end if;
  r := public.inventory_ingredients_list(shop, 'Thịt bò', null, 'all', 10, 0);
  if (r -> 'rows' -> 0 ->> 'reserved')::numeric <> 220 or not (r ->> 'sales_on')::boolean then raise exception 'list reserved %', r; end if;

  -- 4. Completed by the cashier (no stock permission, on an open cash shift): beef 780 g (156.000 đ),
  --    bone 1.800 g, noodles −400 g at 20 đ/g.
  insert into public.store_cash_shifts (store_id, user_id, opening_cash_vnd) values (shop, cashier_id, 0);
  perform set_config('request.jwt.claim.sub', cashier_id::text, true);
  update public.orders set status = 'completed' where id = o2;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  select id into strict sale from public.inventory_sales where order_id = o2 and status = 'posted';
  if (select items from public.inventory_sales where id = sale) <> 2 or (select unrecipe_items from public.inventory_sales where id = sale) <> 1
    or (select value from public.inventory_sales where id = sale) <> 62000 then
    raise exception 'sale header %', (select to_jsonb(s) from public.inventory_sales s where s.id = sale);
  end if;
  select qty, value into q, v from public.inventory_balances where ingredient_id = beef;
  if q <> 780 or v <> 156000 then raise exception 'beef % %', q, v; end if;
  if (select qty from public.inventory_balances where ingredient_id = bone) <> 1800 then raise exception 'bone'; end if;
  select qty, value into q, v from public.inventory_balances where ingredient_id = noodle;
  if q <> -400 or v <> -8000 then raise exception 'noodle % %', q, v; end if;
  if (select created_by from public.inventory_transactions where source_id = sale limit 1) <> cashier_id then raise exception 'sale author'; end if;
  if exists (select 1 from public.inventory_reserved(shop)) then raise exception 'reserved after completion'; end if;
  r := public.inventory_sales_list(shop, today - 1, today, null, 20, 0);
  if (r -> 'rows' -> 0 ->> 'negative')::integer <> 1 or (r -> 'rows' -> 0 ->> 'code') is null or (r ->> 'unrecipe')::integer <> 1 then
    raise exception 'sales list %', r;
  end if;

  -- 5. Once per order: another status write or a second posting changes nothing.
  update public.orders set status = 'completed' where id = o2;
  if public.inventory_post_sale(o2) ->> 'status' <> 'already' then raise exception 'second posting'; end if;
  if (select count(*) from public.inventory_transactions where kind = 'sale' and source_id = sale) <> 3 then raise exception 'ledger rows'; end if;
  begin
    update public.inventory_sale_lines set qty = 1 where sale_id = sale;
    raise exception 'sale line edited';
  exception when insufficient_privilege then null; end;

  -- 6. A receipt into the negative: 1 kg noodles at 30.000 leaves 600 g worth 600 × 30 = 18.000 đ, in one lot of 600 g.
  receipt := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text), jsonb_build_array(
    jsonb_build_object('ingredient_id', noodle, 'unit', 'purchase', 'quantity', '1', 'unit_price', '30000')));
  perform public.inventory_confirm_receipt(shop, receipt);
  select qty, value into q, v from public.inventory_balances where ingredient_id = noodle;
  if q <> 600 or v <> 18000 then raise exception 'noodle after receipt % %', q, v; end if;
  if (select sum(qty_remaining) from public.inventory_lots where ingredient_id = noodle) <> 600 then raise exception 'noodle lot'; end if;

  -- 7. Issues still cannot take more than there is.
  begin
    perform public.inventory_create_issue(shop, gen_random_uuid(), jsonb_build_object('kind', 'spoiled', 'reason', 'Hỏng', 'issued_on', today::text),
      jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'unit', 'base', 'quantity', '5000')));
    raise exception 'issue beyond stock';
  exception when sqlstate 'P0004' then null; end;

  -- 8. Cancelled orders are not deducted.
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '',
    jsonb_build_array(jsonb_build_object('product_id', pho, 'quantity', 1)), 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o3 from public.orders where public_code = r ->> 'public_code';
  update public.orders set status = 'confirmed' where id = o3;
  update public.orders set status = 'cancelled' where id = o3;
  if exists (select 1 from public.inventory_sales where order_id = o3) then raise exception 'cancelled order deducted'; end if;

  -- 9. Switched off again: nothing is taken; a failed sale is posted by the retry.
  perform public.inventory_set_sales_deduct(shop, false);
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '',
    jsonb_build_array(jsonb_build_object('product_id', pho, 'quantity', 1)), 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o4 from public.orders where public_code = r ->> 'public_code';
  update public.orders set status = 'completed' where id = o4;
  if exists (select 1 from public.inventory_sales where order_id = o4) then raise exception 'posted after off'; end if;
  insert into public.inventory_sales (store_id, order_id, warehouse_id, status, occurred_on, error)
  values (shop, o4, public.inventory_default_warehouse(shop), 'failed', today, 'test');
  r := public.inventory_retry_sales(shop);
  if (r ->> 'posted')::integer <> 1 or (select status from public.inventory_sales where order_id = o4) <> 'posted' then raise exception 'retry %', r; end if;
  if (select qty from public.inventory_balances where ingredient_id = beef) <> 670 then raise exception 'beef after retry'; end if;

  -- 10. Balances, ledger and lots agree; usage report by where it went.
  r := public.inventory_reconcile(shop);
  if jsonb_array_length(r -> 'mismatches') <> 0 then raise exception 'reconcile %', r; end if;
  r := public.inventory_usage_report(shop, today - 1, today);
  select (x ->> 'sold')::numeric into q from jsonb_array_elements(r -> 'rows') x where (x ->> 'id')::uuid = beef;
  if q <> 330 then raise exception 'usage %', r; end if;

  -- 11. Staff see quantities, not money; others are refused.
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  r := public.inventory_sale(shop, sale);
  if (r ->> 'can_see_cost')::boolean or r ->> 'value' is not null or r -> 'lines' -> 0 ->> 'value' is not null
    or jsonb_array_length(r -> 'lines') <> 3 or jsonb_array_length(r -> 'dishes') <> 2 then
    raise exception 'kitchen sale %', r;
  end if;
  begin
    perform public.inventory_set_sales_deduct(shop, true);
    raise exception 'kitchen switched on';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', cashier_id::text, true);
  begin
    perform public.inventory_sales_list(shop, today - 1, today, null, 20, 0);
    raise exception 'cashier read sales';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  begin
    perform public.inventory_sale(shop, sale);
    raise exception 'other store read a sale';
  exception when insufficient_privilege then null; end;

  -- 12. The switch is in the owner's change log (warehouse rows).
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  select count(*) into n from public.owner_data_changes(shop, 'inventory', null, null, 0, 100) x where x.table_name = 'inventory_warehouses';
  if n < 2 then raise exception 'change log %', n; end if;
end;
$test$;
select 'inventory_sales: all checks passed';
rollback;
