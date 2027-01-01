-- Run only on GrowDesk Test after 202701010007_store_care.sql; everything is rolled back.
-- Checks: who may read and write, each signal and its limits, notes taking a store off the list and back.
begin;
do $$
declare
  boss uuid := gen_random_uuid(); sup uuid := gen_random_uuid(); fin uuid := gen_random_uuid(); con uuid := gen_random_uuid(); keeper uuid := gen_random_uuid(); actor uuid;
  tag text := 'care-' || left(replace(gen_random_uuid()::text, '-', ''), 12);
  category uuid; quiet uuid; falling uuid; steady uuid; small uuid; blank uuid; virgin uuid; fresh uuid; ending uuid; closed uuid; refusedonly uuid;
  r jsonb; req uuid := gen_random_uuid(); refused boolean; n bigint; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    select u, 'care-'||u::text||'@example.invalid', now(), case when u = keeper then '{"created_by_platform_admin":true}'::jsonb else '{"created_by_platform_admin":true,"account_kind":"platform_admin"}'::jsonb end, '{}' from unnest(array[boss,sup,fin,con,keeper]) u;
  insert into auth.sessions(id,user_id,created_at,refreshed_at) select u, u, now(), now() from unnest(array[boss,sup,fin,con,keeper]) u;
  insert into public.platform_admins(user_id) values (boss);
  insert into public.platform_staff_roles(user_id,role_code) values (sup,'support_admin'), (fin,'finance_admin'), (con,'content_admin');

  insert into public.business_categories(name, slug, merchandise_mode) values (tag, tag, 'food') returning id into category;
  -- Rows are placed in the past as they are: the triggers of a real sale are not what is tested here.
  set local session_replication_role = replica;
  quiet := gen_random_uuid(); falling := gen_random_uuid(); steady := gen_random_uuid(); small := gen_random_uuid(); blank := gen_random_uuid();
  virgin := gen_random_uuid(); fresh := gen_random_uuid(); ending := gen_random_uuid(); closed := gen_random_uuid(); refusedonly := gen_random_uuid();
  insert into public.stores(id, created_by, name, slug, status, business_category_id, created_at, billing_owner_id)
    select x.id, keeper, tag || ' ' || x.label, tag || '-' || x.label, x.status::public.store_status, category, now() - x.age, x.payer
    from (values (quiet,'quiet','active',interval '60 days',null::uuid), (falling,'falling','active',interval '60 days',null), (steady,'steady','active',interval '60 days',null),
      (small,'small','active',interval '60 days',null), (blank,'blank','active',interval '4 days',null), (virgin,'virgin','active',interval '8 days',null),
      (fresh,'fresh','active',interval '1 day',null), (ending,'ending','active',interval '60 days',keeper), (closed,'closed','paused',interval '60 days',null),
      (refusedonly,'refusedonly','active',interval '60 days',null)) as x(id,label,status,age,payer);
  insert into public.products(store_id, name, slug, price_vnd, status)
    select s, 'Mon', 'mon', 10000, 'active' from unnest(array[quiet,falling,steady,small,virgin,ending,closed,refusedonly]) s;
  insert into public.products(store_id, name, slug, price_vnd, status) values (blank, 'Nhap', 'nhap', 10000, 'draft');
  insert into public.orders(id, store_id, public_code, customer_name, customer_phone, status, fulfillment, payment_method, subtotal_vnd, total_vnd, created_at)
    select gen_random_uuid(), x.store, upper(substr(md5(random()::text), 1, 10)), 'K', '0900000000', x.status::public.order_status, 'pickup', 'cash_on_pickup', 10000, 10000, now() - x.age
    from (values (quiet,1,'completed',interval '8 days'), (falling,10,'completed',interval '9 days'), (falling,5,'completed',interval '2 days'),
      (steady,10,'completed',interval '9 days'), (steady,6,'completed',interval '2 days'), (small,9,'completed',interval '9 days'), (small,1,'completed',interval '2 days'),
      (ending,3,'completed',interval '1 day'), (closed,1,'completed',interval '30 days'),
      (refusedonly,1,'completed',interval '20 days'), (refusedonly,4,'cancelled',interval '1 day')) as x(store,times,status,age), generate_series(1, x.times);
  insert into public.merchant_plan_payments(user_id, plan, amount_vnd, status, paid_at, valid_from, valid_until, period_months, sepay_transaction_id)
    values (keeper, 'basic', 49000, 'approved', now() - interval '25 days', now() - interval '25 days', now() + interval '5 days', 1, tag);
  set local session_replication_role = origin;

  -- 1. Reading needs stores.view with two-factor; writing needs stores.manage or support.manage.
  foreach actor in array array[keeper, con, sup, fin, boss] loop
    perform set_config('request.jwt.claim.sub', actor::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'session_id', actor, 'role', 'authenticated', 'aal', case when actor = boss then 'aal1' else 'aal2' end)::text, true);
    refused := false; begin perform public.platform_store_health(); exception when insufficient_privilege then refused := true; end;
    if refused <> (actor in (keeper, con, boss)) then raise exception '1: read by % refused=%', actor, refused; end if;
    refused := false; begin perform public.platform_store_care_history(quiet); exception when insufficient_privilege then refused := true; end;
    if refused <> (actor in (keeper, con, boss)) then raise exception '1: history by % refused=%', actor, refused; end if;
    if actor <> sup then
      refused := false; begin perform public.platform_store_add_care_note(gen_random_uuid(), steady, 'reached', 'Da goi', null); exception when insufficient_privilege then refused := true; end;
      if not refused then raise exception '1: note by %', actor; end if;
    end if;
  end loop;
  if has_any_column_privilege('authenticated', 'public.store_care_notes', 'select') or has_table_privilege('authenticated', 'public.store_care_notes', 'insert')
    or has_function_privilege('anon', 'public.platform_store_health(text, text, text, integer, integer)', 'execute')
    or has_function_privilege('anon', 'public.platform_store_add_care_note(uuid, uuid, text, text, date)', 'execute')
    or has_function_privilege('authenticated', 'public.store_care_guard(boolean)', 'execute') then raise exception '1: privileges'; end if;

  perform set_config('request.jwt.claim.sub', sup::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', sup, 'session_id', sup, 'role', 'authenticated', 'aal', 'aal2')::text, true);

  -- 2. Signals: each store has exactly the expected ones; healthy, new and paused stores are absent.
  r := public.platform_store_health('todo', null, tag, 100, 0);
  if (select jsonb_object_agg(x->>'id', x->'signals') from jsonb_array_elements(r->'rows') x) is distinct from
    jsonb_build_object(quiet, '["no_orders"]'::jsonb, falling, '["dropping"]'::jsonb, blank, '["setup"]'::jsonb, virgin, '["never_ordered"]'::jsonb,
      ending, '["plan"]'::jsonb, refusedonly, '["no_orders"]'::jsonb) then raise exception '2: %', r; end if;
  if (r->>'total')::int <> 6 or r->'rows'->0->>'id' <> ending::text then raise exception '2: total or order %', r; end if;
  if (public.platform_store_health('todo', 'dropping', tag)->>'total')::int <> 1 or (public.platform_store_health('todo', null, tag, 2, 4)->>'total')::int <> 6
    or jsonb_array_length(public.platform_store_health('todo', null, tag, 4, 4)->'rows') <> 2 then raise exception '2: filter or pages'; end if;
  if (public.platform_store_health('todo', null, '%')->>'total')::int <> 0 then raise exception '2: wildcard'; end if;
  refused := false; begin perform public.platform_store_health('all'); exception when invalid_parameter_value then refused := true; end;
  if not refused then raise exception '2: unknown view'; end if;

  -- 3. A note with an appointment moves the store to "scheduled"; the same form twice is one note.
  n := (public.platform_store_health()->'counts'->>'todo')::bigint;
  perform public.platform_store_add_care_note(req, quiet, 'reached', '  Chu quan ban, goi lai  ', today + 3);
  perform public.platform_store_add_care_note(req, quiet, 'reached', 'Chu quan ban, goi lai', today + 3);
  if (select count(*) from public.store_care_notes where store_id = quiet) <> 1 or (select note from public.store_care_notes where store_id = quiet) <> 'Chu quan ban, goi lai'
    or (select created_by from public.store_care_notes where store_id = quiet) <> sup then raise exception '3: note'; end if;
  if (public.platform_store_health()->'counts'->>'todo')::bigint <> n - 1 or (public.platform_store_health('todo', null, tag)->>'total')::int <> 5 then raise exception '3: still listed'; end if;
  r := public.platform_store_health('scheduled', null, tag);
  if (r->>'total')::int <> 1 or r->'rows'->0->>'returns_on' <> (today + 3)::text or r->'rows'->0->'note'->>'outcome' <> 'reached' then raise exception '3: scheduled %', r; end if;

  -- 4. Back on its day, first in the list, also when the signal is gone. Without a day: back after 7 days, only with a signal.
  update public.store_care_notes set next_contact_on = today where store_id = quiet;
  if (public.platform_store_health('todo', 'due', tag)->'rows'->0->>'id') <> quiet::text or (public.platform_store_health('todo', null, tag)->'rows'->0->>'id') <> quiet::text then raise exception '4: due'; end if;
  perform public.platform_store_add_care_note(gen_random_uuid(), steady, 'helping', 'Hen xem lai', today + 1);
  if (public.platform_store_health('scheduled', null, tag)->>'total')::int <> 1 then raise exception '4: healthy store with an appointment'; end if;
  -- now() stands still in a transaction: the first note is moved back so the second one is the latest.
  update public.store_care_notes set created_at = now() - interval '1 minute' where store_id = steady;
  perform public.platform_store_add_care_note(gen_random_uuid(), steady, 'reached', 'On roi', null);
  if (public.platform_store_health('scheduled', null, tag)->>'total')::int <> 0 then raise exception '4: healthy store stays'; end if;
  perform public.platform_store_add_care_note(gen_random_uuid(), falling, 'no_answer', 'Khong nghe may', null);
  if (public.platform_store_health('todo', 'dropping', tag)->>'total')::int <> 0 then raise exception '4: not quiet'; end if;
  update public.store_care_notes set created_at = now() - interval '7 days' where store_id = falling;
  if (public.platform_store_health('todo', 'dropping', tag)->>'total')::int <> 1 then raise exception '4: not back after 7 days'; end if;
  if (select count(*) from public.platform_store_care_history(steady)) <> 2 then raise exception '4: history'; end if;

  -- 5. Refused input.
  refused := false; begin perform public.platform_store_add_care_note(gen_random_uuid(), quiet, 'reached', 'Da goi', today); exception when invalid_parameter_value then refused := true; end;
  if not refused then raise exception '5: today'; end if;
  refused := false; begin perform public.platform_store_add_care_note(gen_random_uuid(), quiet, 'sold', 'Da goi', null); exception when check_violation then refused := true; end;
  if not refused then raise exception '5: outcome'; end if;
  refused := false; begin perform public.platform_store_add_care_note(gen_random_uuid(), quiet, 'reached', '  a ', null); exception when check_violation then refused := true; end;
  if not refused then raise exception '5: short note'; end if;
end $$;
select 'ALL PASSED' as store_care;
rollback;
