-- Run only on GrowDesk Test after 202611300001_dish_sale_price.sql; no fixtures are retained.
-- Checks: orders charge the sale price, a cleared sale charges the base price,
-- a sale price must stay below the base price, and promotion codes discount the reduced subtotal.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  food_category uuid; food_store uuid; dish uuid;
  food_slug text := 'sale-test-' || owner::text;
  result jsonb; rejected boolean;
  v_order record; v_unit bigint;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  values(owner,'sale-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Sale test '||owner::text,food_slug,'food') returning id into food_category;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
  values(owner,'Sale test',food_slug,'active',true,food_category) returning id into food_store;
  insert into public.products(store_id,name,slug,price_vnd,sale_price_vnd,status)
  values(food_store,'Trà đào','tra-dao',30000,25000,'active') returning id into dish;

  -- 1. Sale price is charged: 2 × 25.000.
  result := public.create_guest_order(food_slug,'Test','0900000002','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',2)));
  if (result->>'total_vnd')::bigint <> 50000 then raise exception 'sale price not charged: %', result->>'total_vnd'; end if;
  select i.unit_price_snapshot_vnd into strict v_unit from public.order_items i
  join public.orders o on o.id = i.order_id where o.public_code = result->>'public_code';
  if v_unit <> 25000 then raise exception 'order item snapshot is not the sale price: %', v_unit; end if;

  -- 2. The sale price must be above 0 and below the base price.
  foreach v_unit in array array[30000, 35000, 0]::bigint[] loop
    rejected := false;
    begin
      update public.products set sale_price_vnd = v_unit where id = dish;
    exception when check_violation then rejected := true;
    end;
    if not rejected then raise exception 'sale price % was accepted for base price 30000', v_unit; end if;
  end loop;
  rejected := false;
  begin
    update public.products set price_vnd = 20000 where id = dish;
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'base price was lowered below the sale price'; end if;

  -- 3. Promotion codes discount the already-reduced subtotal: 10% of 50.000.
  insert into public.store_promotions(store_id,code,discount_type,discount_value) values(food_store,'SALE10','percent',10);
  result := public.create_guest_order_with_promotion(food_slug,'Test','0900000003','',
    jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',2)),'cash_on_pickup','pickup',null,null,null,
    'sale-test@example.invalid','SALE10'); -- checkout requires a valid customer email
  select subtotal_vnd, discount_vnd, total_vnd into strict v_order from public.orders where public_code = result->>'public_code';
  if v_order.subtotal_vnd <> 50000 or v_order.discount_vnd <> 5000 or v_order.total_vnd <> 45000 then
    raise exception 'promotion on sale subtotal: subtotal %, discount %, total %', v_order.subtotal_vnd, v_order.discount_vnd, v_order.total_vnd;
  end if;

  -- 4. Clearing the sale charges the base price again.
  update public.products set sale_price_vnd = null where id = dish;
  result := public.create_guest_order(food_slug,'Test','0900000004','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1)));
  if (result->>'total_vnd')::bigint <> 30000 then raise exception 'base price not charged after clearing sale: %', result->>'total_vnd'; end if;
end; $$;
rollback;
