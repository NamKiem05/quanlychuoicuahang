-- Run only on GrowDesk Test after 202701010005_finance_change_log.sql; everything is rolled back.
-- Plan payments are placed in 2021, before GrowDesk existed, so real rows do not mix in.
begin;
do $$
declare
  boss uuid := gen_random_uuid(); buyer uuid := gen_random_uuid(); fin uuid := gen_random_uuid(); sys uuid := gen_random_uuid(); actor uuid;
  req uuid := gen_random_uuid(); a uuid; b uuid; c uuid; rec uuid; r jsonb; m record; n bigint; refused boolean;
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date; this_month date := date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    select u, 'pfin-'||u::text||'@example.invalid', now(),
      case when u = buyer then '{}'::jsonb else '{"created_by_platform_admin":true,"account_kind":"platform_admin"}'::jsonb end, '{}' from unnest(array[boss,buyer,fin,sys]) u;
  -- A live session for everyone, so a refusal below comes from the permission.
  insert into auth.sessions(id,user_id,created_at,refreshed_at) select u, u, now(), now() from unnest(array[boss,buyer,fin,sys]) u;
  insert into public.platform_admins(user_id) values (boss);
  insert into public.platform_staff_roles(user_id,role_code) values (fin,'finance_admin'), (sys,'system_admin');

  insert into public.merchant_plan_payments(user_id, plan, amount_vnd, status, paid_at, valid_from, valid_until, sepay_transaction_id, period_months, upgrade_amount_vnd, upgrade_expires_at) values
    (buyer, 'basic', 49000, 'approved', '2021-03-01 00:30+07', '2021-03-01', '2021-04-01', 'PFIN-1-'||buyer, 1, null, null),       -- 28/02 in UTC, March in Vietnam
    (buyer, 'basic', 49000, 'approved', '2021-03-31 23:30+07', '2021-04-01', '2021-05-01', 'PFIN-2-'||buyer, 1, null, null),
    (buyer, 'plus', 99000, 'approved', '2021-04-05 10:00+07', '2021-04-05', '2021-05-01', 'PFIN-3-'||buyer, 1, 30000, '2021-05-01'),  -- upgrade: 30.000 charged
    (buyer, 'plus', 99000, 'approved', '2021-05-02 10:00+07', '2021-05-02', '2021-05-03', 'PFIN-4-'||buyer, 1, 20000, '2021-05-01');  -- paid after its quote: not revenue
  insert into public.merchant_plan_payments(user_id, plan, amount_vnd, status, paid_at, valid_from, valid_until, is_trial)
    values (buyer, 'basic', 0, 'approved', '2021-03-10', '2021-03-10', '2021-03-20', true);
  insert into public.plan_payment_reviews(sepay_transaction_id, action, refunded_amount_vnd, note, resolved_by, resolved_at)
    values ('PFIN-R-'||buyer, 'refunded', 77000, 'Chuyen thua', boss, '2021-03-15 10:00+07');

  -- 1. Everyone but a full admin with two-factor is refused, also the finance role.
  foreach actor in array array[buyer, fin, sys, boss] loop
    perform set_config('request.jwt.claim.sub', actor::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'session_id', actor, 'role', 'authenticated', 'aal', case when actor = boss then 'aal1' else 'aal2' end)::text, true);
    refused := false; begin perform public.platform_finance_summary('2021-03-01', '2021-03-31'); exception when insufficient_privilege then refused := true; end;
    if not refused then raise exception '1: % read the summary', actor; end if;
    refused := false; begin perform public.platform_finance_save_expense(null, gen_random_uuid(), 'May chu', 'servers', 1000, today, '', null); exception when insufficient_privilege then refused := true; end;
    if not refused then raise exception '1: % wrote an expense', actor; end if;
  end loop;
  if has_any_column_privilege('authenticated', 'public.platform_expenses', 'select') or has_table_privilege('authenticated', 'public.platform_expenses', 'insert')
    or has_function_privilege('authenticated', 'public.platform_plan_income(date, date)', 'execute')
    or has_function_privilege('anon', 'public.platform_finance_summary(date, date)', 'execute') then raise exception '1: privileges'; end if;

  perform set_config('request.jwt.claim.sub', boss::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', boss, 'session_id', boss, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not public.is_platform_admin() then raise exception 'setup: boss is not an admin'; end if;

  -- 2. Expenses, profit and months.
  a := public.platform_finance_save_expense(null, req, '  May   chu ', 'servers', 60000, '2021-03-20', 'thang 3', null);
  if public.platform_finance_save_expense(null, req, 'May chu', 'servers', 60000, '2021-03-20', '', null) <> a then raise exception '2: sent twice, recorded twice'; end if;
  b := public.platform_finance_save_expense(null, gen_random_uuid(), 'Quang cao', 'marketing', 15000, '2021-04-01', '', null);
  r := public.platform_finance_summary('2021-03-01', '2021-03-31');
  if (r->>'revenue')::bigint <> 98000 or (r->>'payments')::int <> 2 or (r->>'expenses')::bigint <> 60000 or (r->>'expense_count')::int <> 1 then raise exception '2: March %', r; end if;
  if (r->'outside_refunds'->>'amount')::bigint <> 77000 then raise exception '2: refunds %', r; end if;
  r := public.platform_finance_summary('2021-03-01', '2021-05-31');
  if (r->>'revenue')::bigint <> 128000 or (r->>'expenses')::bigint <> 75000 then raise exception '2: quarter %', r; end if;
  select count(*), sum(x.revenue) as rev, sum(x.expenses) as exp into m from public.platform_finance_months('2021-03-01', '2021-05-31') x;
  if m.count <> 3 or m.rev <> 128000 or m.exp <> 75000 then raise exception '2: months %', m; end if;
  select max(x.total), sum(x.amount) as net into m from public.platform_finance_entries('2021-03-01', '2021-05-31', 50, 0) x;
  if m.max <> 5 or m.net <> 53000 then raise exception '2: entries %', m; end if;
  -- The business report uses the same rule.
  if (public.get_admin_business_report('2021-03-01')->>'revenue')::bigint <> 98000 then raise exception '2: differs from the business report'; end if;

  -- 3. Edit and void.
  perform public.platform_finance_save_expense(a, null, 'May chu', 'servers', 70000, '2021-03-20', '', null);
  refused := false; begin perform public.platform_finance_void_expense(a, 'x'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: voided without a reason'; end if;
  perform public.platform_finance_void_expense(a, 'Ghi nham');
  refused := false; begin perform public.platform_finance_save_expense(a, null, 'May chu', 'servers', 1, '2021-03-20', '', null); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: a voided expense was edited'; end if;
  if (public.platform_finance_summary('2021-03-01', '2021-03-31')->>'expenses')::bigint <> 0 then raise exception '3: a voided expense still counts'; end if;
  if (public.platform_finance_expenses('2021-03-01', '2021-03-31', null, 'may chu', true)->>'total')::int <> 1 then raise exception '3: voided list'; end if;
  select count(*) into n from public.data_change_log l where l.table_name = 'platform_expenses' and l.row_key = a::text and l.actor_id = boss;
  if n <> 3 then raise exception '3: change log has % rows, want 3', n; end if;

  -- 4. Refused input.
  for m in select * from (values ('x', 'servers', 1000::bigint, today), ('May chu', 'khac', 1000, today), ('May chu', 'servers', 0, today), ('May chu', 'servers', 1000, today + 1)) v(t, cat, amt, d) loop
    refused := false; begin perform public.platform_finance_save_expense(null, gen_random_uuid(), m.t, m.cat, m.amt, m.d, '', null); exception when check_violation or sqlstate '22023' then refused := true; end;
    if not refused then raise exception '4: accepted %', m; end if;
  end loop;
  refused := false; begin perform public.platform_finance_save_expense(null, gen_random_uuid(), 'May chu', 'servers', 1000, today, '', gen_random_uuid()||'.webp'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '4: receipt that does not exist'; end if;

  -- 5. Monthly items: started two months ago, this month and last month wait; one is recorded, one skipped.
  c := public.platform_finance_save_expense(null, gen_random_uuid(), 'Luong', 'payroll', 5000, (this_month - interval '2 months')::date, '', null, true);
  select recurring_id into rec from public.platform_expenses where id = c;
  select x->'due' into r from jsonb_array_elements(public.platform_finance_recurring()) x where x->>'id' = rec::text;
  if jsonb_array_length(r) <> 2 then raise exception '5: due %', r; end if;
  c := public.platform_finance_save_expense(null, gen_random_uuid(), 'Luong', 'payroll', 6000, today, '', null, false, rec, this_month);
  refused := false; begin perform public.platform_finance_save_expense(null, gen_random_uuid(), 'Luong', 'payroll', 6000, today, '', null, false, rec, this_month); exception when unique_violation then refused := true; end;
  if not refused then raise exception '5: a month was recorded twice'; end if;
  perform public.platform_finance_skip_recurring(rec, (this_month - interval '1 month')::date);
  select x into r from jsonb_array_elements(public.platform_finance_recurring()) x where x->>'id' = rec::text;
  if jsonb_array_length(r->'due') <> 0 or (r->>'amount_vnd')::bigint <> 6000 then raise exception '5: after recording %', r; end if;
  perform public.platform_finance_void_expense(c, 'Ghi nham thang');
  select x->'due' into r from jsonb_array_elements(public.platform_finance_recurring()) x where x->>'id' = rec::text;
  if r <> jsonb_build_array(this_month) then raise exception '5: a voided month must wait again %', r; end if;
  perform public.platform_finance_stop_recurring(rec);
  if exists (select 1 from jsonb_array_elements(public.platform_finance_recurring()) x where x->>'id' = rec::text) then raise exception '5: still listed'; end if;

  -- 6. The change log shows expenses to the full admin, not to the system role that may read the rest of it.
  if (select count(*) from public.admin_data_changes('finance', null, boss, 0, 50)) = 0 then raise exception '6: the admin sees no finance changes'; end if;
  perform set_config('request.jwt.claim.sub', sys::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', sys, 'session_id', sys, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if exists (select 1 from public.admin_data_changes(null, null, boss, 0, 200) x where x.table_name like 'platform%expenses') then raise exception '6: the system role reads expenses'; end if;
end;
$$;
rollback;
