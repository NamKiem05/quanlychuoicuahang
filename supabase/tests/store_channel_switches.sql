-- Run only on GrowDesk Test after 202612280002_store_channel_switches.sql; everything is rolled back.
-- Checks: the three switches are owner-only and independent. Online off refuses website orders but not table
-- QR or staff orders, and the bypass never outlives the call; dine-in off closes the QR code only; hidden from
-- the app means absent from every list the app calls, while the store itself stays readable.
begin;
do $$
declare
  owner uuid := gen_random_uuid(); staff uuid := gen_random_uuid(); outsider uuid := gen_random_uuid();
  category uuid; store uuid; dish uuid; table_a uuid; token text; code text;
  slug text := 'chan-test-' || left(replace(owner::text, '-', ''), 12);
  word text := 'zqx' || left(replace(owner::text, '-', ''), 8);
  items jsonb; ctx jsonb; refused boolean; n integer; expected integer;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
    (owner,'chan-owner-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
    (staff,'chan-staff-'||staff::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
    (outsider,'chan-out-'||outsider::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Chan '||owner::text,slug,'food') returning id into category;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(owner,'Quan '||word,slug,'active',true,category) returning id into store;
  update public.stores set location = extensions.st_setsrid(extensions.st_makepoint(100.5, 5.5), 4326)::extensions.geography where id = store;
  insert into public.store_members(store_id,user_id,role) values (store,owner,'owner') on conflict do nothing;
  insert into public.store_members(store_id,user_id,role,staff_role) values (store,staff,'staff','manager');
  insert into public.products(store_id,name,slug,price_vnd,sale_price_vnd,stock_quantity,status)
    values(store,'Mon '||word,'mon',50000,40000,50,'active') returning id into dish;
  items := jsonb_build_array(jsonb_build_object('product_id', dish, 'quantity', 1));

  -- 1. Listed by default; only the owner changes it.
  if (select show_in_app from public.stores where id = store) is not true then raise exception '1: default'; end if;
  for code in select unnest(array[staff::text, outsider::text, '']) loop
    perform set_config('request.jwt.claim.sub', code, true);
    refused := false;
    begin perform public.store_set_show_in_app(store, false); exception when insufficient_privilege then refused := true; end;
    if not refused then raise exception '1: % changed the switch', code; end if;
  end loop;
  if has_function_privilege('anon', 'public.store_set_show_in_app(uuid, boolean)', 'execute')
    or has_function_privilege('anon', 'public.create_guest_order(text,text,text,text,jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.create_guest_order(text,text,text,text,jsonb)', 'execute')
    or has_function_privilege('anon', 'public.store_create_staff_order(uuid,uuid,text,text,text,jsonb)', 'execute')
    or not has_function_privilege('anon', 'public.create_dine_in_order(text,text,text,jsonb)', 'execute')
    or not has_function_privilege('anon', 'public.get_nearby_stores(double precision,double precision,integer,integer)', 'execute')
    or has_column_privilege('authenticated', 'public.stores', 'show_in_app', 'update')
    or not has_column_privilege('anon', 'public.stores', 'show_in_app', 'select') then
    raise exception '1: privileges'; end if;

  -- 2. Online off: the website is refused, tables and staff still order, and the website stays refused after.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.store_set_dine_in_enabled(store, true);
  table_a := public.store_save_table(store, null, 'Ban 1', '', 1, true);
  select qr_token into strict token from public.store_tables where id = table_a;
  update public.stores set accepts_orders = false where id = store;
  if (public.get_dine_in_table(token) ->> 'accepts_orders')::boolean is not true then raise exception '2: table page closed'; end if;
  for n in 1..3 loop
    refused := false;
    begin perform public.create_guest_order(slug, 'Khach', '0901234567', '', items, 'cash_on_pickup', 'pickup', null, null, null, null);
    exception when others then refused := true; end;
    if not refused then raise exception '2: online order accepted, round %', n; end if;
    if n = 1 then
      code := public.create_dine_in_order(token, '', '', items) ->> 'public_code';
      if (select table_id from public.orders where public_code = code) <> table_a then raise exception '2: table order'; end if;
    elsif n = 2 then
      code := public.store_create_staff_order(store, null, '', '', '', items) ->> 'public_code';
      if (select status from public.orders where public_code = code) <> 'confirmed' then raise exception '2: staff order'; end if;
    end if;
    if coalesce(current_setting('growdesk.order_channel', true), '') <> '' then raise exception '2: bypass left on'; end if;
  end loop;

  -- 3. Online on, tables off: the other way round.
  update public.stores set accepts_orders = true where id = store;
  perform public.store_set_dine_in_enabled(store, false);
  if public.get_dine_in_table(token) is not null then raise exception '3: table page open'; end if;
  refused := false;
  begin perform public.create_dine_in_order(token, '', '', items); exception when sqlstate 'P0002' then refused := true; end;
  if not refused then raise exception '3: table order accepted'; end if;
  perform public.create_guest_order(slug, 'Khach', '0901234567', '', items, 'cash_on_pickup', 'pickup', null, null, null, null);

  -- 4. Every list of the app: found while shown, gone while hidden, back when shown again.
  ctx := public.homepage_context(5.5, 100.5, null);
  for n in 1..3 loop
    perform public.store_set_show_in_app(store, n <> 2);
    expected := case when n = 2 then 0 else 1 end;
    if (select count(*) from public.get_nearby_stores(5.5, 100.5, 5000, 10) x where x.store_id = store) <> expected then raise exception '4: nearby %', n; end if;
    if (select count(*) from public.get_nearby_stores_page(5.5, 100.5, 5000, 10, 0) x where x.store_id = store) <> expected then raise exception '4: nearby page %', n; end if;
    if (select count(*) from public.get_nearby_deals(5.5, 100.5, 5000, 10) x where x.store_id = store) <> expected then raise exception '4: deals %', n; end if;
    if (select count(*) from public.search_public_menu(word) x where x.store_id = store) <> expected * 2 then raise exception '4: search %', n; end if;
    if (select count(*) from public.search_menu_ranked(word) x where x.store_id = store) <> expected * 2 then raise exception '4: ranked search %', n; end if;
    if (select count(*) from public.homepage_store_candidates(ctx, 5000) x where x.store_id = store) <> expected then raise exception '4: home stores %', n; end if;
    if (select count(*) from public.homepage_product_candidates(ctx, 5000, false) x where x.store_id = store) <> expected then raise exception '4: home dishes %', n; end if;
    if (select count(*) from public.homepage_products_by_ids(array[dish], ctx)) <> expected then raise exception '4: picked dishes %', n; end if;
    if coalesce(jsonb_array_length(public.homepage_stores_by_ids(array[store], ctx, null)), 0) <> expected then raise exception '4: picked stores %', n; end if;
    if position(store::text in coalesce(public.get_mobile_category_stores(slug, 5.5, 100.5, 0, 20)::text, '')) > 0 is distinct from (n <> 2) then raise exception '4: category %', n; end if;
  end loop;
  perform public.flash_list('feed');

  -- 5. Hidden from the app, the website can still read the store and take orders.
  perform public.store_set_show_in_app(store, false);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  if (select count(*) from public.stores s where s.id = store) <> 1 then raise exception '5: store unreadable'; end if;
  reset role;
  perform public.create_guest_order(slug, 'Khach', '0901234568', '', items, 'cash_on_pickup', 'pickup', null, null, null, null);
end $$;
rollback;
select 'store_channel_switches ok' as result;
