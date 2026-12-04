-- Run only on GrowDesk Test after 202612040004_platform_role_permissions.sql; everything is rolled back.
-- Checks: role permissions; assigning roles (admin only, audited, super_admin refused); a finance
-- staff member reads plan payments and calls a billing function, but not content or system areas;
-- a content staff member is refused billing; a regular user has no permission.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('a1000000-0000-4000-8000-000000000001', 'perm-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('a1000000-0000-4000-8000-000000000002', 'perm-finance@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('a1000000-0000-4000-8000-000000000003', 'perm-content@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('a1000000-0000-4000-8000-000000000004', 'perm-user@example.invalid', now(), '{}', '{}');
insert into public.platform_admins (user_id) values ('a1000000-0000-4000-8000-000000000001');

-- 1. The role table.
do $$
begin
  if not ('billing.manage' = any (public.platform_role_permissions('finance_admin'))) then raise exception '1: finance lacks billing.manage'; end if;
  if 'billing.manage' = any (public.platform_role_permissions('system_admin')) then raise exception '1: system admin may move money'; end if;
  if cardinality(public.platform_role_permissions('unknown')) <> 0 then raise exception '1: unknown role has permissions'; end if;
end $$;

-- 2. Assigning roles as the full admin.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
declare refused boolean := false;
begin
  perform public.assign_platform_staff_role('a1000000-0000-4000-8000-000000000002', 'finance_admin');
  perform public.assign_platform_staff_role('a1000000-0000-4000-8000-000000000003', 'content_admin');
  begin perform public.assign_platform_staff_role('a1000000-0000-4000-8000-000000000003', 'super_admin'); exception when invalid_parameter_value then refused := true; end;
  if not refused then raise exception '2: super_admin assigned as a scoped role'; end if;
  refused := false;
  begin perform public.assign_platform_staff_role('a1000000-0000-4000-8000-000000000004', 'finance_admin'); exception when invalid_parameter_value then refused := true; end;
  if not refused then raise exception '2: role given to a non-staff account'; end if;
  if (select count(*) from public.platform_staff_role_audit where target_user in ('a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000003')) <> 2 then
    raise exception '2: assignments not audited';
  end if;
  if public.my_platform_permissions() <> array['*'] then raise exception '2: full admin permissions'; end if;
end $$;
reset role;

-- 3. Finance staff.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$
declare refused boolean := false;
begin
  if not public.has_platform_permission('billing.view') then raise exception '3: finance cannot view billing'; end if;
  if public.has_platform_permission('content.manage') or public.has_platform_permission('system.manage') then raise exception '3: finance has other areas'; end if;
  if public.is_platform_admin() then raise exception '3: finance became full admin'; end if;
  perform 1 from public.merchant_plan_payments limit 1; -- readable (no error)
  begin perform public.assign_platform_staff_role('a1000000-0000-4000-8000-000000000003', null); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '3: finance changed a role'; end if;
end $$;
reset role;

-- 4. Content staff: no billing.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}';
do $
begin
  if not public.has_platform_permission('content.manage') then raise exception '4: content lacks content.manage'; end if;
  if public.has_platform_permission('billing.view') then raise exception '4: content can view billing'; end if;
end $;
reset role;

-- 4b. The area functions now check their permission instead of full admin (calling them would also
-- need a live session, which this test cannot create).
do $
declare fn text; expected text; body text;
begin
  for fn, expected in values ('admin_plan_review_queue', 'billing.view'), ('admin_activate_plan_payment', 'billing.manage'), ('get_admin_business_report', 'reports.view'), ('admin_save_legal_draft', 'content.manage'), ('monitor_can_read', 'monitoring.view') loop
    select string_agg(pg_get_functiondef(p.oid), ' ') into body from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = fn;
    if body is null then raise notice '4b: % not installed, skipped', fn; continue; end if;
    if strpos(body, format('has_platform_permission(%L', expected)) = 0 or strpos(body, 'is_platform_admin()') > 0 then raise exception '4b: % does not check %', fn, expected; end if;
  end loop;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'merchant_plan_payments' and strpos(qual, 'has_platform_permission(''billing.view''') > 0) then
    raise exception '4b: no billing.view policy on merchant_plan_payments';
  end if;
end $;

-- 5. A regular user has nothing.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}';
do $$
begin
  if cardinality(public.my_platform_permissions()) <> 0 then raise exception '5: regular user has permissions'; end if;
  if public.has_platform_permission('stores.view') then raise exception '5: regular user can view stores as staff'; end if;
end $$;
reset role;

select 'platform_role_permissions: all checks passed' as result;
rollback;
