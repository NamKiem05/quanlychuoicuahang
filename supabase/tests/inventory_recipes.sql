-- Ingredient inventory, phase 2: recipes and dish cost (202612240001, cost from recipes only since 202612260008).
-- Test database only: rolled back.
-- Run: supabase db query --remote -f supabase/tests/inventory_recipes.sql
begin;
do $test$
declare
  owner_id uuid := gen_random_uuid();
  other_owner uuid := gen_random_uuid();
  kitchen_id uuid := gen_random_uuid();
  cashier_id uuid := gen_random_uuid();
  slug_value text := 'recipes-' || replace(gen_random_uuid()::text, '-', '');
  shop uuid; other_shop uuid;
  pho uuid; ga uuid;
  beef uuid; noodle uuid; bone uuid; foreign_item uuid;
  broth uuid; sauce uuid; pho_recipe uuid;
  prep_key uuid := gen_random_uuid();
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  pho_lines jsonb;
  r jsonb;
  result jsonb;
  o1 uuid;
  receipt uuid;
  c numeric;
  n integer;
begin
  -- Grants: tables only through functions; internal helpers not callable.
  if has_table_privilege('authenticated', 'public.inventory_recipes', 'select')
    or has_table_privilege('authenticated', 'public.inventory_recipe_lines', 'insert')
    or has_table_privilege('authenticated', 'public.inventory_recipe_versions', 'select')
    or has_function_privilege('authenticated', 'public.inventory_refresh_dish_costs(uuid,uuid[])', 'execute')
    or has_function_privilege('authenticated', 'public.inventory_recipe_cost(uuid,integer)', 'execute')
    or has_function_privilege('authenticated', 'public.inventory_unit_cost(uuid)', 'execute')
    or has_function_privilege('anon', 'public.inventory_recipes_overview(uuid)', 'execute') then
    raise exception 'invalid grants';
  end if;

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  select u, u::text || '@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'
  from unnest(array[owner_id, other_owner, kitchen_id, cashier_id]) u;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (owner_id, 'Recipes test', slug_value, 'active', true) returning id into shop;
  insert into public.store_members (store_id, user_id, role) values (shop, owner_id, 'owner');
  insert into public.store_members (store_id, user_id, role, staff_role) values
    (shop, kitchen_id, 'staff', 'kitchen'), (shop, cashier_id, 'staff', 'cashier');
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Phở bò', 'pho-bo', 50000, 'active') returning id into pho;
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Gà luộc', 'ga-luoc', 60000, 'active') returning id into ga;
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (other_owner, 'Other recipes', 'other-recipes-' || other_owner, 'active', true) returning id into other_shop;
  insert into public.store_members (store_id, user_id, role) values (other_shop, other_owner, 'owner');

  -- Ingredients: beef 200.000/kg and bone 50.000/kg typed; noodles without any price yet.
  beef := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Thịt bò', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000', 'reference_price', '200000')) ->> 'id')::uuid;
  noodle := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Bánh phở', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000')) ->> 'id')::uuid;
  bone := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Xương ống', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000', 'reference_price', '50000')) ->> 'id')::uuid;
  if (select cost from public.inventory_unit_cost(beef)) <> 200 or (select source from public.inventory_unit_cost(beef)) <> 'reference' then
    raise exception 'reference unit cost';
  end if;
  if (select cost from public.inventory_unit_cost(noodle)) is not null then raise exception 'noodle has a cost'; end if;

  -- 1. Kitchen staff make a prep: 1 batch = 10 lít broth from 2 kg bone. The request key makes it once.
  perform set_config('request.jwt.claim.sub', kitchen_id::text, true);
  r := public.inventory_save_recipe(shop, null, null, prep_key, jsonb_build_object('name', 'Nước dùng bò', 'yield_qty', '10', 'yield_unit', 'lít'),
    jsonb_build_array(jsonb_build_object('ingredient_id', bone, 'quantity', '2000')), null);
  broth := (r ->> 'id')::uuid;
  if (public.inventory_save_recipe(shop, null, null, prep_key, jsonb_build_object('name', 'Nước dùng bò', 'yield_qty', '10', 'yield_unit', 'lít'),
      jsonb_build_array(jsonb_build_object('ingredient_id', bone, 'quantity', '2000')), null) ->> 'id')::uuid <> broth then
    raise exception 'prep key not idempotent';
  end if;
  if (select count(*) from public.inventory_recipes where store_id = shop and kind = 'prep') <> 1 then raise exception 'prep twice'; end if;
  -- The prep page reads it on its own (no dish): no product, one line.
  r := public.inventory_recipe(shop, broth, null);
  if r -> 'product' <> 'null'::jsonb or jsonb_array_length(r -> 'recipe' -> 'lines') <> 1 or jsonb_array_length(r -> 'used_in') <> 0 then
    raise exception 'prep view %', r;
  end if;
  select cost into c from public.inventory_recipe_cost(broth);
  if c <> 100000 then raise exception 'broth batch cost %', c; end if;

  -- 2. Phở: 100 g beef with 10% waste, 200 g noodles (no price), 0,5 lít broth.
  pho_lines := jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'quantity', '100', 'waste_pct', '10'),
    jsonb_build_object('ingredient_id', noodle, 'quantity', '200'),
    jsonb_build_object('prep_id', broth, 'quantity', '0.5'));
  r := public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb, pho_lines, null);
  pho_recipe := (r ->> 'id')::uuid;
  if (r ->> 'version')::integer <> 1 then raise exception 'first version %', r; end if;
  -- Kitchen sees the quantities, not the money.
  r := public.inventory_recipe(shop, null, pho);
  if (r ->> 'can_see_cost')::boolean or r -> 'recipe' ->> 'cost' is not null
    or (r -> 'recipe' -> 'lines' -> 0 ->> 'cost') is not null or (r -> 'recipe' ->> 'missing')::integer <> 1 then
    raise exception 'kitchen view %', r;
  end if;
  begin
    perform public.inventory_set_dish_costing(shop, pho, 'recipe');
    raise exception 'kitchen switched costing';
  exception when insufficient_privilege then null; end;
  -- A line without a price: the dish has no cost yet (its sales count as "chưa có giá vốn").
  if exists (select 1 from public.product_costs where product_id = pho) then raise exception 'cost from an incomplete recipe'; end if;

  -- 3. Once noodles have a price (20.000/kg) the cost is 110 × 200 + 200 × 20 + 0,5 × 10.000 = 31.000 đ,
  --    written to the finance costs by itself (no switch to press).
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  perform public.inventory_save_ingredient(shop, noodle, jsonb_build_object('name', 'Bánh phở', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000', 'reference_price', '20000'));
  r := public.inventory_recipe(shop, null, pho);
  if (r -> 'recipe' ->> 'cost')::numeric <> 31000 or (r -> 'recipe' ->> 'missing')::integer <> 0 then raise exception 'owner view %', r -> 'recipe'; end if;
  if (select unit_cost_vnd from public.product_costs where product_id = pho) <> 31000
    or (select method from public.product_costs where product_id = pho) <> 'recipe' then
    raise exception 'recipe costing %', r;
  end if;
  if (select source from public.product_cost_history where product_id = pho order by id desc limit 1) <> 'recipe' then raise exception 'history source'; end if;

  -- 4. An order recognised now keeps 31.000 đ even when the cost moves later.
  result := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '',
    jsonb_build_array(jsonb_build_object('product_id', pho, 'quantity', 1)), 'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o1 from public.orders where public_code = result ->> 'public_code';
  update public.orders set status = 'completed' where id = o1;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o1) <> 31000 then raise exception 'order cost snapshot'; end if;

  -- 5. A confirmed receipt moves the beef average to 300 đ/g: the dish follows (42.000 đ), the order does not.
  receipt := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text),
    jsonb_build_array(jsonb_build_object('ingredient_id', beef, 'unit', 'purchase', 'quantity', '1', 'unit_price', '300000')));
  perform public.inventory_confirm_receipt(shop, receipt);
  if (select source from public.inventory_unit_cost(beef)) <> 'average' then raise exception 'average source'; end if;
  if (select unit_cost_vnd from public.product_costs where product_id = pho) <> 42000 then
    raise exception 'auto cost %', (select unit_cost_vnd from public.product_costs where product_id = pho);
  end if;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o1) <> 31000 then raise exception 'past order changed'; end if;

  -- 6. Versions: the same lines change nothing; new lines are version 2; a stale editor is refused.
  r := public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb, pho_lines, 1);
  if (r ->> 'changed')::boolean or (r ->> 'version')::integer <> 1 then raise exception 'unchanged save %', r; end if;
  pho_lines := jsonb_set(pho_lines, '{0,quantity}', '"120"');
  r := public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb, pho_lines, 1);
  if (r ->> 'version')::integer <> 2 or (select count(*) from public.inventory_recipe_versions where recipe_id = pho_recipe) <> 2 then
    raise exception 'second version %', r;
  end if;
  -- 132 g × 300 + 4.000 + 5.000 = 48.600 đ
  if (select unit_cost_vnd from public.product_costs where product_id = pho) <> 48600 then raise exception 'cost after edit'; end if;
  begin
    perform public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb, pho_lines, 1);
    raise exception 'stale version accepted';
  exception when sqlstate 'P0006' then null; end;
  begin
    update public.inventory_recipe_versions set note = 'x' where recipe_id = pho_recipe;
    raise exception 'version edited';
  exception when insufficient_privilege then null; end;

  -- 7. Wrong lines: the same ingredient twice, a recipe inside itself (directly or through another prep).
  begin
    perform public.inventory_save_recipe(shop, null, ga, null, '{}'::jsonb, jsonb_build_array(
      jsonb_build_object('ingredient_id', beef, 'quantity', '1'), jsonb_build_object('ingredient_id', beef, 'quantity', '2')), null);
    raise exception 'duplicate line';
  exception when invalid_parameter_value then null; end;
  sauce := (public.inventory_save_recipe(shop, null, null, gen_random_uuid(), jsonb_build_object('name', 'Sốt', 'yield_qty', '1', 'yield_unit', 'lít'),
    jsonb_build_array(jsonb_build_object('prep_id', broth, 'quantity', '0.2')), null) ->> 'id')::uuid;
  begin
    perform public.inventory_save_recipe(shop, broth, null, null, jsonb_build_object('name', 'Nước dùng bò', 'yield_qty', '10', 'yield_unit', 'lít'),
      jsonb_build_array(jsonb_build_object('ingredient_id', bone, 'quantity', '2000'), jsonb_build_object('prep_id', sauce, 'quantity', '1')), null);
    raise exception 'cycle accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_save_recipe(shop, sauce, null, null, jsonb_build_object('name', 'Sốt', 'yield_qty', '1', 'yield_unit', 'lít'),
      jsonb_build_array(jsonb_build_object('prep_id', sauce, 'quantity', '1')), null);
    raise exception 'self use accepted';
  exception when invalid_parameter_value then null; end;
  -- Changing the broth yield reaches the dish through the prep: 0,5 lít of a 20-lít batch = 2.500 đ.
  perform public.inventory_save_recipe(shop, broth, null, null, jsonb_build_object('name', 'Nước dùng bò', 'yield_qty', '20', 'yield_unit', 'lít'),
    jsonb_build_array(jsonb_build_object('ingredient_id', bone, 'quantity', '2000')), null);
  if (select unit_cost_vnd from public.product_costs where product_id = pho) <> 46100 then
    raise exception 'prep change not passed on %', (select unit_cost_vnd from public.product_costs where product_id = pho);
  end if;

  -- 8. A cost cannot be typed any more (202612260008), neither in Tài chính nor by switching the dish to "direct".
  begin
    perform public.finance_set_product_costs(shop, jsonb_build_array(jsonb_build_object('product_id', pho, 'unit_cost_vnd', 40000)));
    raise exception 'typed cost accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.inventory_set_dish_costing(shop, pho, 'direct');
    raise exception 'direct costing accepted';
  exception when invalid_parameter_value then null; end;
  if (select unit_cost_vnd from public.product_costs where product_id = pho) <> 46100 then raise exception 'cost moved by a refused typing'; end if;
  r := public.finance_costs(shop);
  if not exists (select 1 from jsonb_array_elements(r -> 'dishes') d where d ->> 'product_id' = pho::text and (d ->> 'has_recipe')::boolean
      and d ->> 'method' = 'recipe' and (d ->> 'recipe_missing')::integer = 0 and (d ->> 'unit_cost_vnd')::bigint = 46100) then
    raise exception 'finance costs view';
  end if;
  if not exists (select 1 from jsonb_array_elements(r -> 'dishes') d where d ->> 'product_id' = ga::text and not (d ->> 'has_recipe')::boolean
      and d ->> 'unit_cost_vnd' is null) then
    raise exception 'dish without recipe has a cost';
  end if;

  -- 9. Other stores and roles.
  foreign_item := (select id from public.inventory_ingredients where store_id = shop limit 1);
  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  begin
    perform public.inventory_recipe(shop, null, pho);
    raise exception 'other store read a recipe';
  exception when insufficient_privilege then null; end;
  begin
    perform public.inventory_save_recipe(other_shop, null, null, gen_random_uuid(), jsonb_build_object('name', 'Lấy trộm', 'yield_qty', '1', 'yield_unit', 'phần'),
      jsonb_build_array(jsonb_build_object('ingredient_id', foreign_item, 'quantity', '1')), null);
    raise exception 'foreign ingredient used';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub', cashier_id::text, true);
  begin
    perform public.inventory_recipes_overview(shop);
    raise exception 'cashier read recipes';
  exception when insufficient_privilege then null; end;

  -- 10. Deleting: a prep in use is refused; a dish whose recipe is deleted has no cost any more.
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  begin
    perform public.inventory_delete_recipe(shop, broth);
    raise exception 'prep in use deleted';
  exception when foreign_key_violation then null; end;
  perform public.inventory_delete_recipe(shop, pho_recipe);
  if exists (select 1 from public.product_costs where product_id = pho) then raise exception 'dish cost after recipe delete'; end if;
  if exists (select 1 from public.inventory_recipe_versions where recipe_id = pho_recipe) then raise exception 'versions kept'; end if;

  -- 11. Overview and the owner's change log.
  r := public.inventory_recipes_overview(shop);
  if jsonb_array_length(r -> 'preps') <> 2 or jsonb_array_length(r -> 'dishes') <> 2 then raise exception 'overview %', r; end if;
  select count(*) into n from public.owner_data_changes(shop, 'inventory', null, null, 0, 100) x where x.table_name = 'inventory_recipes';
  if n < 3 then raise exception 'change log rows %', n; end if;
end $test$;
select 'inventory_recipes: all checks passed';
rollback;
