-- Cost of goods = value taken out of the stock (202612240004). Test database only: rolled back.
-- Run: supabase db query --remote -f supabase/tests/finance_stock_cost.sql
begin;
do $test$
declare
  owner_id uuid := gen_random_uuid();
  slug_value text := 'stockcost-' || replace(gen_random_uuid()::text, '-', '');
  shop uuid;
  pho uuid; ga uuid; bun uuid;
  beef uuid; noodle uuid; bone uuid;
  broth uuid;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  r jsonb;
  o1 uuid; o2 uuid; o3 uuid;
  sale uuid;
  receipt uuid;
  pho_line uuid; ga_line uuid;
  n integer; n_after integer;
  v numeric;
begin
  -- Grants: the new table and helpers are internal.
  if has_table_privilege('authenticated', 'public.inventory_sale_items', 'select')
    or has_function_privilege('authenticated', 'public.inventory_order_item_usage(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.inventory_record_sale_items(uuid)', 'execute') then
    raise exception 'invalid grants';
  end if;

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  values (owner_id, owner_id::text || '@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  insert into public.stores (created_by, name, slug, status, accepts_orders)
  values (owner_id, 'Stock cost test', slug_value, 'active', true) returning id into shop;
  insert into public.store_members (store_id, user_id, role) values (shop, owner_id, 'owner');
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Phở bò', 'pho-bo', 50000, 'active') returning id into pho;
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Gà luộc', 'ga-luoc', 60000, 'active') returning id into ga;
  insert into public.products (store_id, name, slug, price_vnd, status) values (shop, 'Bún bò', 'bun-bo', 45000, 'active') returning id into bun;

  -- Dish costs: phở 30.000 (its recipe below replaces it), gà 25.000 (no recipe), bún 20.000 (replaced by its recipe).
  -- (Set straight in product_costs: typed costs are gone since 202612260008; the recipes below then write phở's.)
  insert into public.product_costs (product_id, store_id, unit_cost_vnd, method)
  values (pho, shop, 30000, 'recipe'), (ga, shop, 25000, 'recipe'), (bun, shop, 20000, 'recipe');

  -- Stock: beef 1 kg at 200 đ/g, bone 2 kg at 50 đ/g, noodles 2 kg at 20 đ/g.
  beef := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Thịt bò', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000')) ->> 'id')::uuid;
  noodle := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Bánh phở', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000')) ->> 'id')::uuid;
  bone := (public.inventory_save_ingredient(shop, null, jsonb_build_object('name', 'Xương ống', 'base_unit', 'g',
    'purchase_unit', 'kg', 'purchase_factor', '1000')) ->> 'id')::uuid;
  receipt := public.inventory_save_receipt(shop, null, gen_random_uuid(), jsonb_build_object('received_on', today::text), jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'unit', 'purchase', 'quantity', '1', 'unit_price', '200000'),
    jsonb_build_object('ingredient_id', bone, 'unit', 'purchase', 'quantity', '2', 'unit_price', '50000'),
    jsonb_build_object('ingredient_id', noodle, 'unit', 'purchase', 'quantity', '2', 'unit_price', '20000')));
  perform public.inventory_confirm_receipt(shop, receipt);

  -- Recipes: broth 2 kg bone → 10 lít; phở = 100 g beef (10% waste) + 200 g noodles + 0,5 lít broth
  -- = 22.000 + 4.000 + 5.000 = 31.000 đ a bowl. Bún = 30 g beef + 100 g noodles = 6.000 + 2.000 = 8.000 đ. Gà has none.
  broth := (public.inventory_save_recipe(shop, null, null, gen_random_uuid(), jsonb_build_object('name', 'Nước dùng', 'yield_qty', '10', 'yield_unit', 'lít'),
    jsonb_build_array(jsonb_build_object('ingredient_id', bone, 'quantity', '2000')), null) ->> 'id')::uuid;
  perform public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb, jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'quantity', '100', 'waste_pct', '10'),
    jsonb_build_object('ingredient_id', noodle, 'quantity', '200'),
    jsonb_build_object('prep_id', broth, 'quantity', '0.5')), null);
  perform public.inventory_save_recipe(shop, null, bun, null, '{}'::jsonb, jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'quantity', '30'),
    jsonb_build_object('ingredient_id', noodle, 'quantity', '100')), null);

  -- 1. Switched off: the dish costs are used; phở's follows its recipe since 202612260008 (2 × 31.000 + gà 25.000).
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', jsonb_build_array(
    jsonb_build_object('product_id', pho, 'quantity', 2), jsonb_build_object('product_id', ga, 'quantity', 1)),
    'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o1 from public.orders where public_code = r ->> 'public_code';
  update public.orders set status = 'completed' where id = o1;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o1) <> 87000 then
    raise exception 'off cost %', (select sum(cost_vnd) from public.financial_entries where order_id = o1);
  end if;
  if exists (select 1 from public.inventory_sales where order_id = o1) then raise exception 'posted while off'; end if;

  -- 2. Switched on: phở takes its stock value (2 × 31.000), gà keeps its dish cost.
  --    Phở's dish cost is set to 30.000 here (as if its recipe had been costed before the last receipt),
  --    so the stock value differs from it and the difference row can be checked.
  perform public.inventory_set_sales_deduct(shop, true);
  update public.product_costs set unit_cost_vnd = 30000 where product_id = pho;
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', jsonb_build_array(
    jsonb_build_object('product_id', pho, 'quantity', 2), jsonb_build_object('product_id', ga, 'quantity', 1)),
    'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o2 from public.orders where public_code = r ->> 'public_code';
  update public.orders set status = 'confirmed' where id = o2;
  update public.orders set status = 'completed' where id = o2;
  select id into strict sale from public.inventory_sales where order_id = o2 and status = 'posted';
  if (select value from public.inventory_sales where id = sale) <> 62000 then raise exception 'sale value'; end if;
  select id into strict pho_line from public.order_items where order_id = o2 and product_id = pho;
  select id into strict ga_line from public.order_items where order_id = o2 and product_id = ga;
  if (select cost_vnd from public.inventory_sale_items where sale_id = sale and order_item_id = pho_line) <> 62000
    or exists (select 1 from public.inventory_sale_items where sale_id = sale and order_item_id = ga_line) then
    raise exception 'sale items %', (select jsonb_agg(to_jsonb(i)) from public.inventory_sale_items i where i.sale_id = sale);
  end if;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o2 and order_item_id = pho_line) <> 62000
    or (select sum(cost_vnd) from public.financial_entries where order_id = o2 and order_item_id = ga_line) <> 25000 then
    raise exception 'ledger cost %', (select jsonb_agg(jsonb_build_object('item', order_item_id, 'cost', cost_vnd, 'reason', reason))
      from public.financial_entries where order_id = o2);
  end if;
  -- The difference is one 'stock_cost' row, dated like the recognition, with nothing else in it.
  if (select count(*) from public.financial_entries where order_id = o2 and reason = 'stock_cost') <> 1
    or exists (select 1 from public.financial_entries where order_id = o2 and reason = 'stock_cost'
      and (cost_vnd <> 2000 or quantity <> 0 or gross_vnd <> 0 or discount_vnd <> 0 or refund_vnd <> 0 or uncosted_qty <> 0
        or business_date <> (select business_date from public.financial_entries where order_id = o2 and reason = 'recognize' and order_item_id = pho_line))) then
    raise exception 'stock_cost row';
  end if;
  -- Revenue untouched.
  select coalesce(sum(gross_vnd - discount_vnd - refund_vnd + delivery_fee_vnd), 0) into v from public.financial_entries where order_id = o2;
  if v <> 160000 then raise exception 'revenue %', v; end if;

  -- 3. Idempotent: status writes, re-posting and a finance retry add nothing.
  select count(*) into n from public.financial_entries where order_id = o2;
  update public.orders set status = 'completed' where id = o2;
  perform public.finance_post_order(o2);
  perform public.finance_post_order(o2, null, true);
  if public.inventory_post_sale(o2) ->> 'status' <> 'already' then raise exception 'second sale'; end if;
  perform public.inventory_record_sale_items(sale);
  select count(*) into n_after from public.financial_entries where order_id = o2;
  if n_after <> n then raise exception 'duplicate rows % -> %', n, n_after; end if;

  -- 4. A recipe or a dish cost changed later moves nothing: the share was kept at the sale.
  perform public.inventory_save_recipe(shop, null, pho, null, '{}'::jsonb, jsonb_build_array(
    jsonb_build_object('ingredient_id', beef, 'quantity', '300')), null);
  update public.product_costs set unit_cost_vnd = 99000 where product_id = pho;
  perform public.finance_post_order(o2);
  if (select sum(cost_vnd) from public.financial_entries where order_id = o2 and order_item_id = pho_line) <> 62000 then raise exception 'cost moved'; end if;
  begin
    update public.inventory_sale_items set cost_vnd = 1 where sale_id = sale;
    raise exception 'sale item edited';
  exception when insufficient_privilege then null; end;

  -- 5. Lines sharing an ingredient split its value by use and add up to the sale, to the đồng.
  --    Beef now averages (200.000 − 62.000 + …) — whatever it is, the shares must sum to the sale.
  r := public.create_guest_order_with_promotion(slug_value, 'Khách', '0901234567', '', jsonb_build_array(
    jsonb_build_object('product_id', pho, 'quantity', 1), jsonb_build_object('product_id', bun, 'quantity', 3)),
    'cash_on_pickup', 'pickup', '', null, null, '', '');
  select id into strict o3 from public.orders where public_code = r ->> 'public_code';
  update public.orders set status = 'completed' where id = o3;
  select id into strict sale from public.inventory_sales where order_id = o3 and status = 'posted';
  if (select sum(cost_vnd) from public.inventory_sale_items where sale_id = sale) <> round((select value from public.inventory_sales where id = sale)) then
    raise exception 'shares % <> sale %', (select sum(cost_vnd) from public.inventory_sale_items where sale_id = sale),
      (select value from public.inventory_sales where id = sale);
  end if;
  if (select sum(cost_vnd) from public.financial_entries where order_id = o3)
    <> (select sum(cost_vnd) from public.inventory_sale_items where sale_id = sale) then
    raise exception 'ledger vs stock';
  end if;
  -- Bún uses 30 g of the 330 g beef and 100 of the 100 g noodles per bowl (phở now 300 g beef, no noodles).
  if (select count(*) from public.inventory_sale_items where sale_id = sale) <> 2 then raise exception 'two lines'; end if;

  -- 6. Cancelled after completion: finance takes the cost back out with the revenue (the stock stays taken).
  update public.orders set status = 'cancelled' where id = o2;
  if (select coalesce(sum(cost_vnd), 0) from public.financial_entries where order_id = o2) <> 0
    or (select coalesce(sum(order_count), 0) from public.financial_entries where order_id = o2) <> 0 then
    raise exception 'cancel reverse';
  end if;

  -- 7. Every posted sale of the store matches the ledger cost of its lines.
  if exists (
    select 1 from public.inventory_sale_items si
    join public.inventory_sales s on s.id = si.sale_id
    join public.orders o on o.id = s.order_id and o.status = 'completed'
    where s.store_id = shop
      and si.cost_vnd <> (select coalesce(sum(e.cost_vnd), 0) from public.financial_entries e where e.order_item_id = si.order_item_id)
  ) then raise exception 'reconcile stock vs ledger'; end if;
end;
$test$;
rollback;
