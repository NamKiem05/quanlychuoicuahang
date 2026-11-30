-- Run only on GrowDesk Test after 202611300002_cancel_unfulfilled_orders.sql; no fixtures are retained.
-- Checks: a ready pickup order can be cancelled with a reason, portions are not restocked,
-- a reason is required, earlier states and outsiders are refused.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  food_category uuid; food_store uuid; dish uuid;
  food_slug text := 'cancel-test-' || owner::text;
  ready_order uuid; early_order uuid;
  refused boolean; v_status text; v_reason text; v_stock integer; result jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  values(owner,'cancel-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
        (outsider,'cancel-'||outsider::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Cancel test '||owner::text,food_slug,'food') returning id into food_category;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
  values(owner,'Cancel test',food_slug,'active',true,food_category) returning id into food_store;
  insert into public.store_members(store_id,user_id,role) values(food_store,owner,'owner') on conflict do nothing;
  insert into public.products(store_id,name,slug,price_vnd,stock_quantity,status)
  values(food_store,'Cơm gà','com-ga',40000,10,'active') returning id into dish;

  -- Call create_guest_order once into a variable: inside a WHERE clause it would run once per orders row.
  perform set_config('request.jwt.claim.sub', '', true);
  result := public.create_guest_order(food_slug,'Test','0900000005','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',2)));
  select id into strict ready_order from public.orders where public_code = result->>'public_code';
  result := public.create_guest_order(food_slug,'Test','0900000006','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1)));
  select id into strict early_order from public.orders where public_code = result->>'public_code';

  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_update_order_status(food_store, ready_order, 'confirmed');
  perform public.store_update_order_status(food_store, ready_order, 'preparing');
  perform public.store_update_order_status(food_store, ready_order, 'ready');

  -- 1. A reason is required.
  refused := false;
  begin perform public.store_cancel_unfulfilled_order(food_store, ready_order, ' ');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception 'cancel without a reason was accepted'; end if;

  -- 2. Only ready / out_for_delivery orders: a pending order keeps the normal cancel flow.
  refused := false;
  begin perform public.store_cancel_unfulfilled_order(food_store, early_order, 'Khách không đến lấy món');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception 'pending order was cancelled through the unfulfilled flow'; end if;

  -- 3. Someone outside the store is refused.
  perform set_config('request.jwt.claim.sub', outsider::text, true);
  refused := false;
  begin perform public.store_cancel_unfulfilled_order(food_store, ready_order, 'Khách không đến lấy món');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception 'outsider cancelled the order'; end if;

  -- 4. The owner cancels the ready order: status and reason saved, portions not restocked (10 - 2 - 1 = 7).
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_cancel_unfulfilled_order(food_store, ready_order, '  Khách không đến lấy món  ');
  select status::text, store_cancel_reason into strict v_status, v_reason from public.orders where id = ready_order;
  if v_status <> 'cancelled' or v_reason <> 'Khách không đến lấy món' then
    raise exception 'unexpected result: status %, reason %', v_status, v_reason;
  end if;
  select stock_quantity into strict v_stock from public.products where id = dish;
  if v_stock <> 7 then raise exception 'prepared portions were restocked: stock %', v_stock; end if;
  if not exists (select 1 from public.store_order_events where order_id = ready_order and event_type = 'status' and new_value = 'cancelled') then
    raise exception 'cancellation missing from order history';
  end if;
end; $$;
rollback;
