-- Run only on GrowDesk Test after 202612260002, 202612260003, 202612260004, 202612260005 and 202612260007 (delivery carrier migrations);
-- everything is rolled back.
-- Run: supabase db query --remote -f supabase/tests/delivery_assignee.sql
-- Checks: the owner or a manager chooses the carrier while the order waits; only the carrier starts it (a
-- shipper never takes an unchosen order, counter staff may hand one to an outside driver); a second start is refused;
-- only the carrier, the owner or a manager marks it delivered; the owner or a manager reassigns it to a
-- member who delivers (recorded in the history, not shown to the customer); the cash on delivery
-- counts for the carrier even when a manager finishes it; orders taken before the migration keep the
-- old rule; another store sees nothing.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('63000000-0000-4000-8000-000000000001', 'da-owner@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Chủ DA"}'),
  ('63000000-0000-4000-8000-000000000002', 'da-ship-a@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Shipper An"}'),
  ('63000000-0000-4000-8000-000000000003', 'da-ship-b@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Shipper Bình"}'),
  ('63000000-0000-4000-8000-000000000004', 'da-manager@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Quản lý Minh"}'),
  ('63000000-0000-4000-8000-000000000005', 'da-cashier@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Thu ngân Chi"}'),
  ('63000000-0000-4000-8000-000000000006', 'da-waiter@example.invalid', now(), '{"created_by_platform_admin":true}', '{"display_name":"Phục vụ Vy"}'),
  ('63000000-0000-4000-8000-000000000007', 'da-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('63000000-0000-4000-8000-000000000008', 'da-guest@example.invalid', now(), '{}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at)
  select ('64000000-0000-4000-8000-00000000000' || n)::uuid, ('63000000-0000-4000-8000-00000000000' || n)::uuid, now(), now()
  from generate_series(1, 8) n;

-- Grants: helpers are internal; the two new functions are for signed-in members only.
do $$
begin
  if has_function_privilege('authenticated', 'public.store_manages_deliveries(uuid)', 'execute') then raise exception 'manages helper callable'; end if;
  if has_function_privilege('authenticated', 'public.store_member_display_name(uuid)', 'execute') then raise exception 'name helper callable'; end if;
  if not has_function_privilege('authenticated', 'public.store_reassign_delivery(uuid, uuid, uuid)', 'execute') then raise exception 'reassign not granted'; end if;
  if has_function_privilege('anon', 'public.store_reassign_delivery(uuid, uuid, uuid)', 'execute') then raise exception 'anon can reassign'; end if;
  if has_function_privilege('anon', 'public.store_delivery_staff(uuid)', 'execute') then raise exception 'anon reads staff'; end if;
  if not has_function_privilege('authenticated', 'public.store_respond_delivery(uuid, uuid, boolean)', 'execute') then raise exception 'respond not granted'; end if;
  if has_function_privilege('anon', 'public.store_respond_delivery(uuid, uuid, boolean)', 'execute') then raise exception 'anon answers offers'; end if;
  if has_function_privilege('anon', 'public.store_update_order_status(uuid, uuid, public.order_status)', 'execute') then raise exception 'anon moves orders'; end if;
  if has_table_privilege('authenticated', 'public.orders', 'update') then raise exception 'orders updatable by clients'; end if;
end $$;

do $$
declare
  owner uuid := '63000000-0000-4000-8000-000000000001';
  ship_a uuid := '63000000-0000-4000-8000-000000000002';
  ship_b uuid := '63000000-0000-4000-8000-000000000003';
  manager uuid := '63000000-0000-4000-8000-000000000004';
  cashier uuid := '63000000-0000-4000-8000-000000000005';
  waiter uuid := '63000000-0000-4000-8000-000000000006';
  other uuid := '63000000-0000-4000-8000-000000000007';
  guest uuid := '63000000-0000-4000-8000-000000000008';
  category uuid; store uuid; other_store uuid;
  slug text := 'da-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid(); o4 uuid := gen_random_uuid(); o5 uuid := gen_random_uuid(); o6 uuid := gen_random_uuid();
  rec public.orders%rowtype; r jsonb; refused boolean; n integer; names text;
begin
  insert into public.business_categories(name, slug, merchandise_mode) values ('DA ' || slug, slug, 'food') returning id into category;
  -- No billing owner: a legacy store keeps every plan feature (cash shifts included).
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (owner, 'DA', slug, 'active', true, category) returning id into store;
  insert into public.stores(created_by, name, slug, status, accepts_orders, business_category_id)
    values (other, 'DA other', slug || '-o', 'active', true, category) returning id into other_store;
  insert into public.store_members(store_id, user_id, role) values (store, owner, 'owner') on conflict do nothing;
  insert into public.store_members(store_id, user_id, role, staff_role) values
    (store, ship_a, 'staff', 'shipper'), (store, ship_b, 'staff', 'shipper'), (store, manager, 'staff', 'manager'),
    (store, cashier, 'staff', 'cashier'), (store, waiter, 'staff', 'waiter');
  insert into public.store_members(store_id, user_id, role) values (other_store, other, 'owner') on conflict do nothing;
  insert into public.orders (id, store_id, public_code, customer_name, customer_phone, fulfillment, delivery_address, delivery_latitude, delivery_longitude, delivery_distance_m, payment_method, status, payment_status, subtotal_vnd, total_vnd, customer_user_id)
  values
    (o1, store, 'DA-1', 'Khách 1', '0900000001', 'delivery', '1 Lê Lợi', 10.77, 106.70, 1200, 'cash_on_delivery', 'ready', 'unpaid', 80000, 80000, guest),
    (o2, store, 'DA-2', 'Khách 2', '0900000002', 'delivery', '2 Lê Lợi', 10.77, 106.70, 1200, 'cash_on_delivery', 'ready', 'unpaid', 60000, 60000, null),
    -- Already on its way before the migration: nobody took it.
    (o3, store, 'DA-3', 'Khách 3', '0900000003', 'delivery', '3 Lê Lợi', 10.77, 106.70, 1200, 'cash_on_delivery', 'out_for_delivery', 'unpaid', 40000, 40000, null),
    (o4, store, 'DA-4', 'Khách 4', '0900000004', 'pickup', null, null, null, null, 'cash_on_pickup', 'ready', 'unpaid', 30000, 30000, null),
    (o5, store, 'DA-5', 'Khách 5', '0900000005', 'delivery', '5 Lê Lợi', 10.77, 106.70, 1200, 'bank_transfer', 'ready', 'paid', 20000, 20000, null),
    (o6, store, 'DA-6', 'Khách 6', '0900000006', 'delivery', '6 Lê Lợi', 10.77, 106.70, 1200, 'bank_transfer', 'ready', 'paid', 25000, 25000, null);

  -- 1. A shipper cannot take an order nobody chose them for (202612260003).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'out_for_delivery'); exception when insufficient_privilege then refused := sqlerrm = 'delivery not assigned'; end;
  if not refused then raise exception '1: shipper took an unassigned order'; end if;
  -- The manager chooses An while the order waits: it stays "ready", reserved for An.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '64000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
  r := public.store_reassign_delivery(store, o1, ship_a);
  select * into strict rec from public.orders where id = o1;
  if (r ->> 'changed')::boolean is not true or rec.status <> 'ready' or rec.delivery_assignee_id is distinct from ship_a or rec.delivery_assigned_at is null then
    raise exception '1: choice saved as % %', r, to_jsonb(rec);
  end if;
  if not exists (select 1 from public.store_order_events where order_id = o1 and event_type = 'delivery' and old_value is null and new_value = 'Shipper An') then
    raise exception '1: choice not in history';
  end if;
  -- Bình and a waiter cannot send An's order; An starts it.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_b, 'session_id', '64000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'out_for_delivery'); exception when insufficient_privilege then refused := sqlerrm = 'delivery assigned to another member'; end;
  if not refused then raise exception '1: another shipper started it'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', waiter, 'session_id', '64000000-0000-4000-8000-000000000006', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'out_for_delivery'); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '1: waiter sent a chosen order'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  -- An has not answered the offer yet (202612260004): no start.
  if (select delivery_accepted_at from public.orders where id = o1) is not null then raise exception '1: offer accepted by itself'; end if;
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'out_for_delivery'); exception when insufficient_privilege then refused := sqlerrm = 'delivery not accepted'; end;
  if not refused then raise exception '1: started before accepting'; end if;
  r := public.store_respond_delivery(store, o1, true);
  if (r ->> 'accepted')::boolean is not true or (select delivery_accepted_at from public.orders where id = o1) is null then raise exception '1: accept saved as %', r; end if;
  if not exists (select 1 from public.store_order_events where order_id = o1 and event_type = 'delivery_accepted' and new_value = 'Shipper An') then raise exception '1: accept not in history'; end if;
  r := public.store_respond_delivery(store, o1, false);
  if (r ->> 'changed')::boolean is not false or (select delivery_assignee_id from public.orders where id = o1) is distinct from ship_a then raise exception '1: late decline changed it %', r; end if;
  perform public.store_update_order_status(store, o1, 'out_for_delivery');
  select * into strict rec from public.orders where id = o1;
  if rec.status <> 'out_for_delivery' or rec.delivery_assignee_id is distinct from ship_a then raise exception '1: start saved as %', to_jsonb(rec); end if;
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'out_for_delivery'); exception when sqlstate '22023' then refused := sqlerrm = 'delivery already taken'; end;
  if not refused then raise exception '1: started twice'; end if;

  -- 2. Bình (and a cashier, who may deliver) cannot mark An's order delivered.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_b, 'session_id', '64000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'completed'); exception when insufficient_privilege then refused := sqlerrm = 'delivery taken by another member'; end;
  if not refused then raise exception '2: another shipper completed it'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', cashier, 'session_id', '64000000-0000-4000-8000-000000000005', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'completed'); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '2: cashier completed it'; end if;

  -- 3. Names of the members who deliver: never the e-mail; not for another store's owner.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  select count(*), string_agg(display_name, ',' order by display_name) into n, names from public.store_delivery_staff(store);
  -- Owner, manager, cashier and both shippers deliver; the waiter does not.
  if n <> 5 or names like '%@%' or names not like '%Shipper An%' or names like '%Phục vụ%' then raise exception '3: staff list % %', n, names; end if;
  -- Pictures (202612260005): the avatar columns never carry an e-mail address.
  if exists (select 1 from public.store_delivery_staff(store) where avatar_path like '%@%' or social_picture like '%@%') then raise exception '3: picture column leaks e-mail'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', other, 'session_id', '64000000-0000-4000-8000-000000000007', 'role', 'authenticated')::text, true);
  if exists (select 1 from public.store_delivery_staff(store)) then raise exception '3: other store read the staff'; end if;

  -- 4. Reassigning: not for a shipper, nor another store; only to a member who delivers; never once the
  --    order is on its way with its carrier (202612260007).
  refused := false;
  begin perform public.store_reassign_delivery(store, o2, ship_b); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '4: other store reassigned'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_reassign_delivery(store, o2, ship_b); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '4: shipper reassigned'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '64000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
  -- o1 left with An: the manager cannot change the carrier, finish it or cancel it any more.
  refused := false;
  begin perform public.store_reassign_delivery(store, o1, ship_b); exception when insufficient_privilege then refused := sqlerrm = 'delivery on its way'; end;
  if not refused then raise exception '4: carrier changed on the way'; end if;
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'completed'); exception when insufficient_privilege then refused := sqlerrm = 'delivery taken by another member'; end;
  if not refused then raise exception '4: manager finished it for the carrier'; end if;
  refused := false;
  begin perform public.store_cancel_unfulfilled_order(store, o1, 'Không liên lạc được khách'); exception when insufficient_privilege then refused := sqlerrm = 'delivery on its way'; end;
  if not refused then raise exception '4: manager cancelled it on the way'; end if;
  -- o2 still waits: the manager chooses and changes its carrier.
  refused := false;
  begin perform public.store_reassign_delivery(store, o2, waiter); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '4: reassigned to a waiter'; end if;
  refused := false;
  begin perform public.store_reassign_delivery(store, o2, other); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '4: reassigned to a non-member'; end if;
  r := public.store_reassign_delivery(store, o2, ship_b);
  if (r ->> 'changed')::boolean is not true or r ->> 'assignee' <> 'Shipper Bình' then raise exception '4: reassign returned %', r; end if;
  r := public.store_reassign_delivery(store, o2, ship_b);
  if (r ->> 'changed')::boolean is not false then raise exception '4: same member counted as a change'; end if;
  perform public.store_reassign_delivery(store, o2, ship_a);
  if (select delivery_assignee_id from public.orders where id = o2) is distinct from ship_a then raise exception '4: carrier not changed'; end if;
  if not exists (select 1 from public.store_order_events where order_id = o2 and event_type = 'delivery'
    and old_value = 'Shipper Bình' and new_value = 'Shipper An' and actor_id = manager) then raise exception '4: change not in history'; end if;
  if (select count(*) from public.store_order_events where order_id = o2 and event_type = 'delivery') <> 2 then raise exception '4: repeat recorded'; end if;
  refused := false;
  begin perform public.store_reassign_delivery(store, o4, ship_b); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '4: reassigned a pickup order'; end if;
  -- Nor may the manager start o2 for An.
  refused := false;
  begin perform public.store_update_order_status(store, o2, 'out_for_delivery'); exception when insufficient_privilege then refused := sqlerrm = 'delivery assigned to another member'; end;
  if not refused then raise exception '4: manager started it for the carrier'; end if;

  -- 5. An finishes o1: an open shift first, then the cash counts for An.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_update_order_status(store, o1, 'completed'); exception when others then refused := sqlerrm = 'cash shift required'; end;
  if not refused then raise exception '5: completed without a shift'; end if;
  perform public.store_open_cash_shift(store, 0);
  perform public.store_update_order_status(store, o1, 'completed');
  select * into strict rec from public.orders where id = o1;
  if rec.status <> 'completed' or rec.payment_status <> 'paid' or rec.payment_confirmed_by is distinct from ship_a then
    raise exception '5: delivered saved as %', to_jsonb(rec);
  end if;
  -- A delivered order is not waiting any more.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '64000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_reassign_delivery(store, o1, ship_b); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '5: reassigned a delivered order'; end if;

  -- 6. An accepts o2, leaves, and reports it could not be delivered: the carrier cancels it themselves.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  perform public.store_respond_delivery(store, o2, true);
  perform public.store_update_order_status(store, o2, 'out_for_delivery');
  -- Bình (another shipper) cannot report it.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_b, 'session_id', '64000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_cancel_unfulfilled_order(store, o2, 'Không liên lạc được khách'); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: another shipper cancelled it'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_cancel_unfulfilled_order(store, o2, 'x'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '6: one-letter reason accepted'; end if;
  perform public.store_cancel_unfulfilled_order(store, o2, 'Không liên lạc được khách');
  select * into strict rec from public.orders where id = o2;
  if rec.status <> 'cancelled' or rec.store_cancel_reason <> 'Không liên lạc được khách' or rec.payment_status = 'paid' then
    raise exception '6: failed delivery saved as %', to_jsonb(rec);
  end if;

  -- 7. Taken before the migration (no carrier): any member who delivers, as before.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_b, 'session_id', '64000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  perform public.store_open_cash_shift(store, 0);
  perform public.store_update_order_status(store, o3, 'completed');
  if (select status from public.orders where id = o3) <> 'completed' then raise exception '7: legacy order not completed'; end if;

  -- 7b. Counter staff hand an order nobody was chosen for to an outside driver, and become its carrier.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', waiter, 'session_id', '64000000-0000-4000-8000-000000000006', 'role', 'authenticated')::text, true);
  perform public.store_update_order_status(store, o5, 'out_for_delivery');
  if (select delivery_assignee_id from public.orders where id = o5) is distinct from waiter then raise exception '7b: outside driver hand-over not recorded'; end if;
  -- The waiter does not deliver, so the order is not locked to them: the manager finishes it.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '64000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
  perform public.store_update_order_status(store, o5, 'completed');
  if (select status from public.orders where id = o5) <> 'completed' then raise exception '7b: outside driver order not finished'; end if;

  -- 8. Pickup orders are untouched: no carrier is recorded.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', cashier, 'session_id', '64000000-0000-4000-8000-000000000005', 'role', 'authenticated')::text, true);
  perform public.store_open_cash_shift(store, 0);
  perform public.store_update_order_status(store, o4, 'completed');
  if (select delivery_assignee_id from public.orders where id = o4) is not null then raise exception '8: pickup got a carrier'; end if;

  -- 8b. Turning a delivery down gives it back without a carrier; only the one offered may answer.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '64000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
  perform public.store_reassign_delivery(store, o6, ship_b);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_a, 'session_id', '64000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_respond_delivery(store, o6, true); exception when insufficient_privilege then refused := sqlerrm = 'delivery not offered to this member'; end;
  if not refused then raise exception '8b: another shipper answered'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', other, 'session_id', '64000000-0000-4000-8000-000000000007', 'role', 'authenticated')::text, true);
  refused := false;
  begin perform public.store_respond_delivery(store, o6, true); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '8b: other store answered'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', ship_b, 'session_id', '64000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  r := public.store_respond_delivery(store, o6, false);
  select * into strict rec from public.orders where id = o6;
  if (r ->> 'accepted')::boolean is not false or rec.status <> 'ready' or rec.delivery_assignee_id is not null or rec.delivery_accepted_at is not null then
    raise exception '8b: decline saved as % %', r, to_jsonb(rec);
  end if;
  if not exists (select 1 from public.store_order_events where order_id = o6 and event_type = 'delivery_declined' and new_value = 'Shipper Bình' and actor_id = ship_b) then
    raise exception '8b: decline not in history';
  end if;
  refused := false;
  begin perform public.store_respond_delivery(store, o6, true); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '8b: answered after declining'; end if;
  -- The manager choosing themselves needs no answer.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', manager, 'session_id', '64000000-0000-4000-8000-000000000004', 'role', 'authenticated')::text, true);
  perform public.store_reassign_delivery(store, o6, manager);
  if (select delivery_accepted_at from public.orders where id = o6) is null then raise exception '8b: self choice left unanswered'; end if;

  -- 9. The customer's feed leaves out the change of carrier (staff names).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', guest, 'session_id', '64000000-0000-4000-8000-000000000008', 'role', 'authenticated')::text, true);
  r := public.customer_notifications(50);
  if jsonb_array_length(r) = 0 then raise exception '9: customer feed empty'; end if;
  if exists (select 1 from jsonb_array_elements(r) e where e ->> 'kind' like 'delivery%' or e ->> 'value' like '%Shipper%') then
    raise exception '9: carrier change shown to the customer: %', r;
  end if;

  raise notice 'delivery_assignee: all checks passed';
end $$;

rollback;
