-- Run only on GrowDesk Test after 202612020001_dine_in_enum_values.sql and 202612020002_dine_in_tables.sql;
-- everything is rolled back.
-- Checks: owner-only table setup and the food-only switch; the QR token is the only way in (wrong,
-- rotated or disabled tokens are refused); a dine-in round is a normal order (prices, stock) with no
-- phone, tagged with the table; serving ends at completed without marking it paid; the table bill
-- pays exactly the rounds shown, refuses unconfirmed or foreign rounds and accepts a repeat;
-- other stores cannot touch it; online pickup orders still work; a table with orders cannot be deleted.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  staff uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  food_category uuid; retail_category uuid;
  food_store uuid; retail_store uuid; other_store uuid;
  slug text := 'dine-test-' || left(replace(owner::text, '-', ''), 12);
  dish uuid;
  table_a uuid; table_b uuid; other_table uuid;
  token_a text; token_b text; old_token text;
  round1 jsonb; round2 jsonb; round3 jsonb; online jsonb; settled jsonb; tracked jsonb;
  order1 uuid; order2 uuid; order3 uuid;
  rec public.orders%rowtype;
  refused boolean; v_stock integer;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
    (owner,'dine-owner-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
    (staff,'dine-staff-'||staff::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
    (outsider,'dine-out-'||outsider::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Dine test '||owner::text,slug,'food') returning id into food_category;
  insert into public.business_categories(name,slug,merchandise_mode) values('Dine retail '||owner::text,slug||'-r','general') returning id into retail_category;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(owner,'Dine test',slug,'active',true,food_category) returning id into food_store;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(owner,'Dine retail',slug||'-r','active',true,retail_category) returning id into retail_store;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(outsider,'Other food',slug||'-o','active',true,food_category) returning id into other_store;
  insert into public.store_members(store_id,user_id,role) values
    (food_store,owner,'owner'),(retail_store,owner,'owner'),(other_store,outsider,'owner')
    on conflict do nothing;
  -- Staff carry a role since 202612060001; staff from before became managers.
  insert into public.store_members(store_id,user_id,role,staff_role) values (food_store,staff,'staff','manager');
  insert into public.products(store_id,name,slug,price_vnd,stock_quantity,status)
    values(food_store,'Phở bò','pho-bo',50000,10,'active') returning id into dish;

  -- 1. Setup is owner-only; the switch is for food stores only.
  perform set_config('request.jwt.claim.sub', staff::text, true);
  refused := false;
  begin perform public.store_set_dine_in_enabled(food_store, true); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '1: staff turned dine-in on'; end if;
  refused := false;
  begin perform public.store_save_table(food_store, null, 'Bàn 1', '', 0, true); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '1: staff created a table'; end if;

  perform set_config('request.jwt.claim.sub', owner::text, true);
  refused := false;
  begin perform public.store_set_dine_in_enabled(retail_store, true); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '1: dine-in turned on for a retail store'; end if;

  table_a := public.store_save_table(food_store, null, '  Bàn 1 ', 'Tầng 1', 1, true);
  table_b := public.store_save_table(food_store, null, 'Bàn 2', '', 2, true);
  select qr_token into strict token_a from public.store_tables where id = table_a;
  select qr_token into strict token_b from public.store_tables where id = table_b;
  if (select name from public.store_tables where id = table_a) <> 'Bàn 1' then raise exception '1: table name not trimmed'; end if;
  refused := false;
  begin perform public.store_save_table(food_store, null, 'bàn 1', '', 3, true); exception when unique_violation then refused := true; end;
  if not refused then raise exception '1: duplicate table name accepted'; end if;

  -- 2. Before the switch is on, the QR code leads nowhere.
  perform set_config('request.jwt.claim.sub', '', true);
  if public.get_dine_in_table(token_a) is not null then raise exception '2: table visible while dine-in is off'; end if;
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_set_dine_in_enabled(food_store, true);

  -- 3. A customer (no account) reads the table and orders a round: no phone, priced by the server.
  perform set_config('request.jwt.claim.sub', '', true);
  if public.get_dine_in_table(token_a) ->> 'table_name' <> 'Bàn 1' or public.get_dine_in_table(token_a) ->> 'store_slug' <> slug then
    raise exception '3: table lookup %', public.get_dine_in_table(token_a);
  end if;
  if public.get_dine_in_table(repeat('0', 32)) is not null or public.get_dine_in_table('not-a-token') is not null then
    raise exception '3: unknown token resolved';
  end if;
  round1 := public.create_dine_in_order(token_a, '', 'Ít hành', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 2)));
  select * into strict rec from public.orders where public_code = round1 ->> 'public_code';
  order1 := rec.id;
  if rec.fulfillment <> 'dine_in' or rec.payment_method <> 'pay_at_counter' or rec.payment_status <> 'unpaid'
    or rec.customer_phone is not null or rec.table_id <> table_a or rec.table_name_snapshot <> 'Bàn 1'
    or rec.customer_name <> 'Bàn 1' or rec.store_id <> food_store or rec.total_vnd <> 100000 or rec.status <> 'pending' then
    raise exception '3: round 1 saved as %', to_jsonb(rec);
  end if;
  select stock_quantity into v_stock from public.products where id = dish;
  if v_stock <> 8 then raise exception '3: stock % (expected 8)', v_stock; end if;
  round2 := public.create_dine_in_order(token_a, 'Anh Nam', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1)));
  select id into strict order2 from public.orders where public_code = round2 ->> 'public_code';
  if (select customer_name from public.orders where id = order2) <> 'Anh Nam' then raise exception '3: customer name not kept'; end if;

  refused := false;
  begin perform public.create_dine_in_order(repeat('a', 32), '', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1)));
  exception when sqlstate 'P0002' then refused := true; end;
  if not refused then raise exception '3: order with an unknown token accepted'; end if;

  -- 4. The device sees its own rounds of this table only.
  tracked := public.track_dine_in_orders(token_a, array[round1 ->> 'public_code', round2 ->> 'public_code']);
  -- Both rounds share created_at here (one transaction), so the round is found by its code.
  if jsonb_array_length(tracked) <> 2 or (select e -> 'items' -> 0 ->> 'quantity' from jsonb_array_elements(tracked) e
      where e ->> 'public_code' = round1 ->> 'public_code') <> '2' then
    raise exception '4: tracking %', tracked;
  end if;
  if jsonb_array_length(public.track_dine_in_orders(token_b, array[round1 ->> 'public_code'])) <> 0 then
    raise exception '4: another table read the round';
  end if;

  -- 5. Serving: pending -> confirmed -> preparing -> ready -> completed; still unpaid (paid at the counter).
  perform set_config('request.jwt.claim.sub', staff::text, true);
  perform public.store_update_order_status(food_store, order1, 'confirmed');
  perform public.store_update_order_status(food_store, order1, 'preparing');
  perform public.store_update_order_status(food_store, order1, 'ready');
  perform public.store_update_order_status(food_store, order1, 'completed');
  select * into strict rec from public.orders where id = order1;
  if rec.status <> 'completed' or rec.payment_status <> 'unpaid' then raise exception '5: after serving %', to_jsonb(rec); end if;

  -- 6. The bill refuses an unconfirmed round, a round of another table and outsiders.
  refused := false;
  begin perform public.store_settle_table_bill(food_store, table_a, array[order1, order2]); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '6: bill with an unconfirmed round settled'; end if;
  perform public.store_update_order_status(food_store, order2, 'confirmed');
  refused := false;
  begin perform public.store_settle_table_bill(food_store, table_b, array[order1]); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '6: round settled on the wrong table'; end if;

  perform set_config('request.jwt.claim.sub', outsider::text, true);
  refused := false;
  begin perform public.store_settle_table_bill(food_store, table_a, array[order1, order2]); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: outsider settled the bill'; end if;
  refused := false;
  begin perform public.store_rotate_table_qr(food_store, table_a); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: outsider rotated the QR code'; end if;

  -- 7. A round placed while the bill is open is not paid with it; a repeat of the same bill is accepted.
  perform set_config('request.jwt.claim.sub', '', true);
  round3 := public.create_dine_in_order(token_a, '', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1)));
  select id into strict order3 from public.orders where public_code = round3 ->> 'public_code';
  perform set_config('request.jwt.claim.sub', staff::text, true);
  -- Staff take money only during their own open shift (202612060008).
  perform public.store_open_cash_shift(food_store, 0);
  settled := public.store_settle_table_bill(food_store, table_a, array[order1, order2]);
  if (settled ->> 'orders')::int <> 2 or (settled ->> 'newly_paid')::int <> 2 or (settled ->> 'total_vnd')::bigint <> 150000 then
    raise exception '7: settle %', settled;
  end if;
  if (select payment_status from public.orders where id = order3) <> 'unpaid' then raise exception '7: later round was paid'; end if;
  if (select count(*) from public.orders where id in (order1, order2) and payment_status = 'paid' and payment_confirmed_by = staff) <> 2 then
    raise exception '7: rounds not marked paid by the staff';
  end if;
  settled := public.store_settle_table_bill(food_store, table_a, array[order1, order2]);
  if (settled ->> 'newly_paid')::int <> 0 then raise exception '7: repeat paid again %', settled; end if;

  -- 8. Rotating the code locks out the old one; a disabled table takes no orders.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  old_token := token_a;
  token_a := public.store_rotate_table_qr(food_store, table_a);
  perform set_config('request.jwt.claim.sub', '', true);
  if token_a = old_token or public.get_dine_in_table(old_token) is not null or public.get_dine_in_table(token_a) is null then
    raise exception '8: rotation';
  end if;
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_save_table(food_store, table_b, 'Bàn 2', '', 2, false);
  perform set_config('request.jwt.claim.sub', '', true);
  refused := false;
  begin perform public.create_dine_in_order(token_b, '', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1)));
  exception when sqlstate 'P0002' then refused := true; end;
  if not refused then raise exception '8: disabled table took an order'; end if;

  -- 9. Online pickup orders are unchanged: phone kept, no table, cash on pickup.
  online := public.create_guest_order(slug, 'Khách online', '0900000009', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1)));
  select * into strict rec from public.orders where public_code = online ->> 'public_code';
  if rec.fulfillment <> 'pickup' or rec.table_id is not null or rec.customer_phone <> '0900000009' or rec.payment_method <> 'cash_on_pickup' then
    raise exception '9: online order %', to_jsonb(rec);
  end if;
  begin
    update public.orders set customer_phone = null where id = rec.id;
    raise exception '9: online order without phone accepted';
  exception when check_violation then null;
  end;

  -- 10. A table with orders cannot be deleted; an unused one can. Another store cannot reach it.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  refused := false;
  begin perform public.store_delete_table(food_store, table_a); exception when foreign_key_violation then refused := true; end;
  if not refused then raise exception '10: table with orders deleted'; end if;
  other_table := public.store_save_table(food_store, null, 'Bàn tạm', '', 9, true);
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  refused := false;
  begin perform public.store_delete_table(food_store, other_table); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '10: outsider deleted a table'; end if;
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_delete_table(food_store, other_table);
  if exists (select 1 from public.store_tables where id = other_table) then raise exception '10: unused table not deleted'; end if;
end $$;

-- 11. Table rows are readable by store members only (RLS).
-- auth.uid() prefers request.jwt.claim.sub, still set to the owner above: clear it.
select set_config('request.jwt.claim.sub', '', true);
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid())::text, true);
do $$
begin
  if exists (select 1 from public.store_tables) then raise exception '11: a non-member read table rows'; end if;
end $$;
reset role;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'dine_in_tables: all checks passed' as result;
rollback;
