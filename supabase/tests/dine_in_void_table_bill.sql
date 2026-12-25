-- Run only on GrowDesk Test after 202612020006_dine_in_void_table_bill.sql; everything is rolled back.
-- Checks: only the owner voids a table bill, with a reason; the rounds shown are cancelled with the
-- reason (served ones too) and stay unpaid; portions come back only for rounds the kitchen had not
-- finished; a changed or paid bill is refused; a repeat changes nothing; other stores cannot void it.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  staff uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  category uuid; store uuid; other_store uuid; dish uuid; table_a uuid; token text;
  slug text := 'dine-void-' || left(replace(owner::text, '-', ''), 12);
  r jsonb; o_served uuid; o_new uuid; o_late uuid; o_paid uuid;
  result jsonb; refused boolean; v_stock integer;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
    (owner,'dine-void-owner-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
    (staff,'dine-void-staff-'||staff::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
    (outsider,'dine-void-out-'||outsider::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Dine void '||owner::text,slug,'food') returning id into category;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(owner,'Dine void',slug,'active',true,category) returning id into store;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(outsider,'Other void',slug||'-o','active',true,category) returning id into other_store;
  insert into public.store_members(store_id,user_id,role) values
    (store,owner,'owner'),(other_store,outsider,'owner') on conflict do nothing;
  -- Staff carry a role since 202612060001; staff from before became managers.
  insert into public.store_members(store_id,user_id,role,staff_role) values (store,staff,'staff','manager');
  insert into public.products(store_id,name,slug,price_vnd,stock_quantity,status)
    values(store,'Cơm gà','com-ga',40000,10,'active') returning id into dish;

  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_set_dine_in_enabled(store, true);
  table_a := public.store_save_table(store, null, 'Bàn 5', '', 1, true);
  select qr_token into strict token from public.store_tables where id = table_a;

  -- Round 1 (2 dishes) is served; round 2 (3 dishes) still awaits confirmation. Stock 10 -> 5.
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 2)));
  select id into strict o_served from public.orders where public_code = r ->> 'public_code';
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 3)));
  select id into strict o_new from public.orders where public_code = r ->> 'public_code';
  perform set_config('request.jwt.claim.sub', staff::text, true);
  perform public.store_update_order_status(store, o_served, 'confirmed');
  perform public.store_update_order_status(store, o_served, 'preparing');
  perform public.store_update_order_status(store, o_served, 'ready');
  perform public.store_update_order_status(store, o_served, 'completed');

  -- 1. Staff and other stores cannot void; a missing or too short reason is refused.
  refused := false;
  begin perform public.store_void_table_bill(store, table_a, array[o_served, o_new], 'Khách bỏ về');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '1: staff voided the bill'; end if;
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  refused := false;
  begin perform public.store_void_table_bill(store, table_a, array[o_served, o_new], 'Khách bỏ về');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '1: outsider voided the bill'; end if;
  refused := false;
  begin perform public.store_void_table_bill(other_store, table_a, array[o_served, o_new], 'Khách bỏ về');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '1: bill voided through another store'; end if;
  perform set_config('request.jwt.claim.sub', owner::text, true);
  refused := false;
  begin perform public.store_void_table_bill(store, table_a, array[o_served, o_new], ' x ');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '1: short reason accepted'; end if;

  -- 2. A round of the shown bill was rejected meanwhile (bill changed): refused, nothing changes.
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1)));
  select id into strict o_late from public.orders where public_code = r ->> 'public_code';
  perform set_config('request.jwt.claim.sub', staff::text, true);
  perform public.store_update_order_status(store, o_late, 'rejected');
  perform set_config('request.jwt.claim.sub', owner::text, true);
  refused := false;
  begin perform public.store_void_table_bill(store, table_a, array[o_served, o_new, o_late], 'Khách bỏ về');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '2: changed bill voided'; end if;
  if (select status from public.orders where id = o_served) <> 'completed' or (select status from public.orders where id = o_new) <> 'pending' then
    raise exception '2: rounds changed by a refused void';
  end if;

  -- 3. The bill shown again (served + pending round) is voided with the trimmed reason, still unpaid.
  result := public.store_void_table_bill(store, table_a, array[o_served, o_new], '  Khách bỏ về không thanh toán  ');
  if (result ->> 'orders')::int <> 2 or (result ->> 'total_vnd')::bigint <> 200000 then raise exception '3: result %', result; end if;
  if exists (select 1 from public.orders where id in (o_served, o_new)
      and (status <> 'cancelled' or payment_status = 'paid' or store_cancel_reason <> 'Khách bỏ về không thanh toán')) then
    raise exception '3: rounds not cancelled with the reason';
  end if;
  if (select status from public.orders where id = o_late) <> 'rejected' then raise exception '3: rejected round touched'; end if;
  -- Stock: 10 - 2 - 3 - 1 = 4, +1 when o_late was rejected = 5; the pending round (3) comes back,
  -- the served one (2) does not: 8.
  select stock_quantity into v_stock from public.products where id = dish;
  if v_stock <> 8 then raise exception '3: stock % (expected 8)', v_stock; end if;

  -- 4. Sending the same voided bill again changes nothing.
  result := public.store_void_table_bill(store, table_a, array[o_served, o_new], 'Khách bỏ về không thanh toán');
  if (result ->> 'orders')::int <> 0 then raise exception '4: repeat %', result; end if;
  select stock_quantity into v_stock from public.products where id = dish;
  if v_stock <> 8 then raise exception '4: repeat restocked again (%)', v_stock; end if;

  -- 5. A paid round cannot be voided.
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.create_dine_in_order(token, '', '', jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1)));
  select id into strict o_paid from public.orders where public_code = r ->> 'public_code';
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_update_order_status(store, o_paid, 'confirmed');
  perform public.store_settle_table_bill(store, table_a, array[o_paid]);
  refused := false;
  begin perform public.store_void_table_bill(store, table_a, array[o_paid], 'Nhập nhầm');
  exception when sqlstate '22023' then refused := true; end;
  if not refused or (select status from public.orders where id = o_paid) <> 'confirmed' then raise exception '5: paid round voided'; end if;
end $$;

select 'dine_in_void_table_bill: all checks passed' as result;
rollback;
