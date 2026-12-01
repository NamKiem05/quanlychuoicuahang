-- Run only on GrowDesk Test after 202612020005_dine_in_bill_promotion.sql; everything is rolled back.
-- Checks: a code applies once to the whole table bill (minimum on the bill, one use counted, discount
-- spread over the rounds), totals stay consistent, a repeat changes nothing, and refused codes leave
-- the bill unpaid.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  category uuid; store uuid; noodles uuid; tea uuid; table_a uuid; token text;
  slug text := 'dine-promo-' || left(replace(owner::text, '-', ''), 12);
  r1 jsonb; r2 jsonb; r3 jsonb; o1 uuid; o2 uuid; o3 uuid;
  result jsonb; refused boolean; v_use integer; v_sum bigint;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    values (owner,'dine-promo-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Dine promo '||owner::text,slug,'food') returning id into category;
  -- No billing owner: a legacy store keeps every plan feature, promotions included.
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(owner,'Dine promo',slug,'active',true,category) returning id into store;
  insert into public.store_members(store_id,user_id,role) values(store,owner,'owner') on conflict do nothing;
  insert into public.products(store_id,name,slug,price_vnd,status) values(store,'Bún bò','bun-bo',50000,'active') returning id into noodles;
  insert into public.products(store_id,name,slug,price_vnd,status) values(store,'Trà đá','tra-da',30000,'active') returning id into tea;
  insert into public.store_promotions(store_id,code,discount_type,discount_value,minimum_subtotal_vnd,usage_limit)
    values(store,'BAN20K','fixed',20000,120000,1), (store,'GIAM10','percent',10,0,null);

  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_set_dine_in_enabled(store, true);
  table_a := public.store_save_table(store, null, 'Bàn 1', '', 1, true);
  select qr_token into strict token from public.store_tables where id = table_a;

  perform set_config('request.jwt.claim.sub', '', true);
  r1 := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', noodles, 'quantity', 2)));
  r2 := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict o1 from public.orders where public_code = r1 ->> 'public_code';
  select id into strict o2 from public.orders where public_code = r2 ->> 'public_code';

  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_update_order_status(store, o1, 'confirmed');
  perform public.store_update_order_status(store, o2, 'confirmed');

  -- 1. Below the minimum (one round of 30 000 alone) the code is refused and nothing is paid.
  refused := false;
  begin perform public.store_settle_table_bill(store, table_a, array[o2], 'ban20k');
  exception when sqlstate '22023' then refused := true; end;
  if not refused or (select payment_status from public.orders where id = o2) <> 'unpaid' then raise exception '1: minimum not enforced'; end if;

  -- 2. Whole bill 130 000 with BAN20K: 20 000 off once, spread 4 615 (30 000 round) + 15 385 (100 000 round).
  result := public.store_settle_table_bill(store, table_a, array[o1, o2], ' ban20k ');
  if (result ->> 'discount_vnd')::bigint <> 20000 or (result ->> 'total_vnd')::bigint <> 110000 or result ->> 'promotion_code' <> 'BAN20K' then
    raise exception '2: result %', result;
  end if;
  if (select discount_vnd from public.orders where id = o2) <> 4615 or (select discount_vnd from public.orders where id = o1) <> 15385 then
    raise exception '2: shares % / %', (select discount_vnd from public.orders where id = o1), (select discount_vnd from public.orders where id = o2);
  end if;
  select sum(total_vnd) into v_sum from public.orders where id in (o1, o2) and payment_status = 'paid' and total_vnd = subtotal_vnd - discount_vnd;
  if v_sum <> 110000 then raise exception '2: totals %', v_sum; end if;
  select usage_count into v_use from public.store_promotions where store_id = store and code = 'BAN20K';
  if v_use <> 1 then raise exception '2: usage %', v_use; end if;

  -- 3. Sending the paid bill again (double click) changes nothing and uses no more.
  result := public.store_settle_table_bill(store, table_a, array[o1, o2], 'BAN20K');
  if (result ->> 'newly_paid')::int <> 0 or (result ->> 'discount_vnd')::bigint <> 20000
    or (select usage_count from public.store_promotions where store_id = store and code = 'BAN20K') <> 1 then
    raise exception '3: repeat %', result;
  end if;

  -- 4. A used-up code is refused on the next bill, which stays unpaid; a percent code then works.
  perform set_config('request.jwt.claim.sub', '', true);
  r3 := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', noodles, 'quantity', 3)));
  select id into strict o3 from public.orders where public_code = r3 ->> 'public_code';
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_update_order_status(store, o3, 'confirmed');
  refused := false;
  begin perform public.store_settle_table_bill(store, table_a, array[o3], 'BAN20K');
  exception when sqlstate '22023' then refused := true; end;
  if not refused or (select payment_status from public.orders where id = o3) <> 'unpaid' then raise exception '4: used-up code accepted'; end if;
  result := public.store_settle_table_bill(store, table_a, array[o3], 'GIAM10');
  if (result ->> 'discount_vnd')::bigint <> 15000 or (select total_vnd from public.orders where id = o3) <> 135000 then
    raise exception '4: percent %', result;
  end if;

  -- 5. Without a code the bill is paid at full price (unchanged behaviour).
  perform set_config('request.jwt.claim.sub', '', true);
  r3 := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', tea, 'quantity', 1)));
  select id into strict o3 from public.orders where public_code = r3 ->> 'public_code';
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_update_order_status(store, o3, 'confirmed');
  result := public.store_settle_table_bill(store, table_a, array[o3]);
  if (result ->> 'discount_vnd')::bigint <> 0 or (result ->> 'total_vnd')::bigint <> 30000 then raise exception '5: no code %', result; end if;
end $$;

select 'dine_in_bill_promotion: all checks passed' as result;
rollback;
