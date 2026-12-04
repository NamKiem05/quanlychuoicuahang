-- Staff roles get real, fixed permissions.
--
-- Until now only support_admin had a scoped permission (support tickets); the other catalogue roles
-- (202611180015) were labels. Platform admins (platform_admins) keep full access: is_platform_admin()
-- is unchanged and still means "everything". This migration adds:
--   * platform_role_permissions(role): the fixed permissions of each staff role (single source of
--     truth, also shown on /admin/roles through platform_role_permission_matrix());
--   * has_platform_permission(p): full admin, or a staff role holding p;
--   * my_platform_permissions(): the caller's permissions (the app filters menus and pages with it);
--   * assign_platform_staff_role(target, role): give or remove any staff role (one role per account);
--   * area by area, the admin functions and RLS policies of that area now accept the permission:
--     each listed function is re-created from its live definition with is_platform_admin() replaced
--     by has_platform_permission('<permission>'), and each listed table gets extra permissive policies
--     copied from its admin policies. Existing policies are not dropped, so full admins lose nothing.
-- Deleting stores, managing staff, the admin overview and the monitoring security/platform/alert
-- pages stay full-admin only.
begin;

-- ---------------------------------------------------------------------------
-- 1. Permissions of each role
create function public.platform_role_permissions(role text) returns text[]
language sql immutable set search_path = '' as $$
  select case role
    when 'support_admin' then array['stores.view', 'accounts.view', 'orders.view', 'support.manage', 'chat.manage']
    when 'finance_admin' then array['stores.view', 'orders.view', 'billing.view', 'billing.manage', 'reports.view']
    when 'sales_admin' then array['stores.view', 'stores.manage', 'accounts.view', 'billing.view', 'plans.manage', 'reports.view']
    when 'technical_admin' then array['stores.view', 'orders.view', 'support.manage', 'monitoring.view']
    when 'content_admin' then array['content.manage']
    when 'system_admin' then array['stores.view', 'stores.manage', 'accounts.view', 'accounts.manage', 'billing.view', 'orders.view',
      'reports.view', 'support.manage', 'chat.manage', 'content.manage', 'monitoring.view', 'system.manage']
    else array[]::text[]
  end;
$$;

create function public.has_platform_permission(permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() or exists (
    select 1 from public.platform_staff_roles r
    where r.user_id = (select auth.uid()) and permission = any (public.platform_role_permissions(r.role_code))
  );
$$;

create function public.my_platform_permissions() returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when public.is_platform_admin() then array['*']
    else coalesce((select public.platform_role_permissions(r.role_code) from public.platform_staff_roles r where r.user_id = (select auth.uid())), array[]::text[])
  end;
$$;

create function public.platform_role_permission_matrix() returns table(role_code text, permissions text[])
language sql stable security definer set search_path = '' as $$
  select c.code, public.platform_role_permissions(c.code) from public.platform_role_catalog c
  where public.is_platform_admin() and c.code <> 'super_admin' order by c.sort_order;
$$;

revoke all on function public.platform_role_permissions(text), public.has_platform_permission(text),
  public.my_platform_permissions(), public.platform_role_permission_matrix() from public, anon, authenticated;
grant execute on function public.platform_role_permissions(text), public.has_platform_permission(text),
  public.my_platform_permissions(), public.platform_role_permission_matrix() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Assigning a role (any catalogue role except super_admin, which is full admin access)
create function public.assign_platform_staff_role(target_user uuid, role text) returns void
language plpgsql security definer set search_path = '' as $$
declare previous text;
begin
  if public.is_platform_admin() is not true then raise exception 'not authorized' using errcode = '42501'; end if;
  if target_user is null or not public.is_dedicated_platform_account(target_user) then raise exception 'invalid staff account' using errcode = '22023'; end if;
  if role is not null and (role = 'super_admin' or not exists (select 1 from public.platform_role_catalog where code = role)) then
    raise exception 'invalid role' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_user::text, 4381));
  if exists (select 1 from public.platform_admins where user_id = target_user) then raise exception 'account has full admin access' using errcode = '22023'; end if;
  select role_code into previous from public.platform_staff_roles where user_id = target_user;
  if previous is not distinct from role then return; end if;
  if role is null then
    delete from public.platform_staff_roles where user_id = target_user;
  else
    insert into public.platform_staff_roles (user_id, role_code, granted_by) values (target_user, role, auth.uid())
      on conflict (user_id) do update set role_code = excluded.role_code, granted_by = excluded.granted_by, granted_at = now();
  end if;
  insert into public.platform_staff_role_audit (target_user, actor_id, old_role, new_role) values (target_user, auth.uid(), previous, role);
end;
$$;
revoke all on function public.assign_platform_staff_role(uuid, text) from public, anon, authenticated;
grant execute on function public.assign_platform_staff_role(uuid, text) to authenticated;

-- The former support-only switch now goes through the general one.
create or replace function public.assign_support_staff_role(target_user uuid, enable_role boolean)
returns void language sql security definer set search_path = '' as $$
  select public.assign_platform_staff_role(target_user, case when enable_role then 'support_admin' end);
$$;

-- Support tickets: any role holding support.manage.
create or replace function public.has_support_ticket_permission()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_platform_permission('support.manage');
$$;

-- ---------------------------------------------------------------------------
-- 3. Functions of each area: re-created from the live definition with the permission check.
do $$
declare
  mapping jsonb := jsonb_build_object(
    'stores.view', jsonb_build_array('get_admin_store_sales_revenue'),
    'stores.manage', jsonb_build_array('admin_reset_store_module', 'admin_set_store_business_category', 'admin_set_store_module'),
    'billing.view', jsonb_build_array('admin_plan_review_queue', 'admin_invoice_billing_store', 'admin_service_invoice_candidates', 'admin_service_invoice_summary', 'admin_service_invoice_view'),
    'billing.manage', jsonb_build_array('admin_grant_plan_time', 'admin_activate_plan_payment', 'admin_resolve_plan_money', 'admin_cancel_service_invoice', 'admin_issue_service_invoice', 'admin_record_service_invoice_transfer'),
    'reports.view', jsonb_build_array('get_admin_business_report'),
    'chat.manage', jsonb_build_array('assign_store_chat', 'send_store_admin_message'),
    'monitoring.view', jsonb_build_array('monitor_can_read'),
    'content.manage', jsonb_build_array(
      'admin_send_platform_notification', 'admin_set_category_module',
      'admin_discard_legal_draft', 'admin_notify_legal_version', 'admin_publish_legal_draft', 'admin_restore_legal_version', 'admin_save_legal_draft', 'admin_update_legal_document',
      'admin_archive_theme', 'admin_autosave_theme', 'admin_change_theme_library', 'admin_confirm_theme_transfer', 'admin_create_theme_from_source', 'admin_delete_unreleased_theme',
      'admin_get_theme_library', 'admin_list_theme_creation_sources', 'admin_list_theme_library', 'admin_list_theme_licenses', 'admin_publish_theme', 'admin_release_theme',
      'admin_restore_theme_version', 'admin_save_theme_details', 'admin_set_theme_component_status', 'admin_theme_component_usage', 'admin_theme_distribution_stats',
      'admin_theme_overview', 'admin_theme_overview_report', 'admin_theme_ticket_priority', 'admin_theme_version_report', 'admin_theme_visibility', 'admin_update_theme_policy')
  );
  permission text; fn text; proc record; definition text; changed integer := 0;
begin
  for permission in select jsonb_object_keys(mapping) loop
    for fn in select jsonb_array_elements_text(mapping -> permission) loop
      for proc in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = fn loop
        definition := pg_get_functiondef(proc.oid);
        if definition !~ 'is_platform_admin\(\)' then raise notice 'skip %: no admin check', fn; continue; end if;
        execute regexp_replace(definition, '(public\.)?is_platform_admin\(\)', format('public.has_platform_permission(%L)', permission), 'g');
        changed := changed + 1;
      end loop;
    end loop;
  end loop;
  -- Ticket assignees and the staff list: any role holding support.manage, not only support_admin.
  for proc in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('admin_update_support_ticket', 'get_support_staff') loop
    definition := pg_get_functiondef(proc.oid);
    execute regexp_replace(definition, '(\w+\.)?role_code\s*=\s*''support_admin''', '''support.manage'' = any (public.platform_role_permissions(\1role_code))', 'g');
  end loop;
  raise notice '% admin functions now check a permission', changed;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Tables of each area: permissive policies copied from the admin ones, for the listed commands.
-- Read-only permissions copy SELECT only; manage permissions also INSERT and UPDATE (never DELETE).
do $$
declare
  areas jsonb := jsonb_build_array(
    jsonb_build_object('p', 'stores.view', 'cmds', 'select', 't', jsonb_build_array('stores', 'store_members', 'store_domains', 'products', 'categories', 'orders', 'store_module_settings', 'platform_modules', 'business_categories', 'business_category_module_settings', 'profiles')),
    jsonb_build_object('p', 'stores.manage', 'cmds', 'select,insert,update', 't', jsonb_build_array('stores', 'store_module_settings')),
    jsonb_build_object('p', 'accounts.view', 'cmds', 'select', 't', jsonb_build_array('profiles', 'store_members', 'stores')),
    jsonb_build_object('p', 'billing.view', 'cmds', 'select', 't', jsonb_build_array('merchant_plan_payments', 'service_plans', 'service_plan_drafts', 'plan_payment_reviews', 'service_invoices', 'sepay_plan_transfer_events', 'vnpay_ipn_events', 'stores', 'profiles')),
    jsonb_build_object('p', 'plans.manage', 'cmds', 'select,insert,update', 't', jsonb_build_array('service_plans', 'service_plan_drafts')),
    jsonb_build_object('p', 'orders.view', 'cmds', 'select', 't', jsonb_build_array('orders', 'order_items', 'stores')),
    jsonb_build_object('p', 'reports.view', 'cmds', 'select', 't', jsonb_build_array('stores', 'orders')),
    jsonb_build_object('p', 'chat.manage', 'cmds', 'select,insert,update', 't', jsonb_build_array('store_admin_messages', 'store_chat_assignments', 'store_chat_presence', 'store_chat_assignment_history')),
    jsonb_build_object('p', 'chat.manage', 'cmds', 'select', 't', jsonb_build_array('stores', 'profiles')),
    jsonb_build_object('p', 'content.manage', 'cmds', 'select,insert,update', 't', jsonb_build_array('platform_notifications', 'platform_notification_recipients', 'platform_notification_settings',
      'legal_documents', 'legal_document_versions', 'legal_document_events', 'business_categories', 'business_category_module_settings', 'platform_modules',
      'storefront_template_catalog', 'storefront_theme_versions', 'storefront_theme_policy', 'storefront_component_templates')),
    jsonb_build_object('p', 'content.manage', 'cmds', 'select', 't', jsonb_build_array('legal_acceptances', 'storefront_theme_purchases', 'storefront_theme_licenses', 'storefront_store_theme', 'reviews', 'stores')),
    jsonb_build_object('p', 'system.manage', 'cmds', 'select,insert,update', 't', jsonb_build_array('platform_general_settings', 'platform_payment_settings', 'platform_notification_settings',
      'platform_operations_settings', 'platform_security_settings', 'platform_storage_settings', 'backup_records', 'backup_restore_records',
      'shipping_providers', 'shipping_provider_accounts', 'shipping_account_checks', 'store_domains')),
    jsonb_build_object('p', 'system.manage', 'cmds', 'select', 't', jsonb_build_array('admin_store_security_audit', 'stores'))
  );
  area jsonb; tbl text; pol record; cmd text; name text; check_expr text; using_expr text; added integer := 0;
  replace_admin constant text := '(public\.)?is_platform_admin\(\)';
begin
  for area in select * from jsonb_array_elements(areas) loop
    for tbl in select jsonb_array_elements_text(area -> 't') loop
      if to_regclass('public.' || tbl) is null then raise notice 'skip table % (missing)', tbl; continue; end if;
      for pol in select * from pg_policies where schemaname = 'public' and tablename = tbl
        and (coalesce(qual, '') ~ replace_admin or coalesce(with_check, '') ~ replace_admin) loop
        -- Restrictive policies are left alone (none of the listed tables has an admin one today).
        if pol.permissive = 'RESTRICTIVE' then raise notice 'skip restrictive policy % on %', pol.policyname, tbl; continue; end if;
        foreach cmd in array string_to_array(area ->> 'cmds', ',') loop
          if pol.cmd <> 'ALL' and lower(pol.cmd) <> cmd then continue; end if;
          using_expr := case when pol.qual is null then null else regexp_replace(pol.qual, replace_admin, format('public.has_platform_permission(%L)', area ->> 'p'), 'g') end;
          check_expr := case when pol.with_check is null then using_expr else regexp_replace(pol.with_check, replace_admin, format('public.has_platform_permission(%L)', area ->> 'p'), 'g') end;
          name := left(pol.policyname, 36) || '_' || replace(area ->> 'p', '.', '_') || '_' || left(cmd, 3);
          execute format('drop policy if exists %I on public.%I', name, tbl);
          if cmd = 'select' and using_expr is not null then
            execute format('create policy %I on public.%I for select to authenticated using (%s)', name, tbl, using_expr);
          elsif cmd = 'insert' and check_expr is not null then
            execute format('create policy %I on public.%I for insert to authenticated with check (%s)', name, tbl, check_expr);
          elsif cmd = 'update' and using_expr is not null then
            execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', name, tbl, using_expr, coalesce(check_expr, using_expr));
          else continue;
          end if;
          added := added + 1;
        end loop;
      end loop;
    end loop;
  end loop;
  raise notice '% staff policies added', added;
end;
$$;

commit;
