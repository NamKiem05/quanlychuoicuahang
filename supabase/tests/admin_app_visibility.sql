-- Run only on GrowDesk Test after 202612290002_admin_app_visibility.sql; everything is rolled back.
-- Checks: only stores.manage hides a store; a hidden store leaves the app lists and its owner cannot bring it
-- back; releasing it restores the owner's own choice; other stores never read the reason.
begin;
do $$
declare
  owner uuid := gen_random_uuid(); other uuid := gen_random_uuid(); sales uuid := gen_random_uuid(); support uuid := gen_random_uuid();
  category uuid; store uuid; actor uuid; refused boolean; choice boolean; bad text;
  slug text := 'appvis-' || left(replace(owner::text, '-', ''), 12);
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
    select u, 'appvis-'||u::text||'@example.invalid', now(), '{"created_by_platform_admin":true}', '{}' from unnest(array[owner,other,sales,support]) u;
  insert into public.business_categories(name,slug,merchandise_mode) values('Appvis '||owner::text,slug,'food') returning id into category;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id) values(owner,'Quan appvis',slug,'active',true,category) returning id into store;
  update public.stores set location = extensions.st_setsrid(extensions.st_makepoint(100.5, 5.5), 4326)::extensions.geography where id = store;
  insert into public.store_members(store_id,user_id,role) values (store,owner,'owner') on conflict do nothing;
  insert into public.platform_staff_roles(user_id,role_code) values (sales,'sales_admin'),(support,'support_admin');
  -- Staff need a second factor at sign-in (growdesk_staff_aal_ok).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', sales, 'role', 'authenticated', 'aal', 'aal2')::text, true);

  -- 1. Who may hide a store.
  foreach actor in array array[owner, other, support] loop
    perform set_config('request.jwt.claim.sub', actor::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    refused := false;
    begin perform public.admin_set_store_app_hidden(store, true, 'Khong duoc phep'); exception when insufficient_privilege then refused := true; end;
    if not refused then raise exception '1: % hid the store', actor; end if;
  end loop;
  if has_function_privilege('anon', 'public.admin_set_store_app_hidden(uuid, boolean, text)', 'execute')
    or has_table_privilege('authenticated', 'public.store_app_blocks', 'insert') or has_table_privilege('authenticated', 'public.store_app_blocks', 'update')
    or has_table_privilege('authenticated', 'public.store_app_blocks', 'delete') or has_any_column_privilege('anon', 'public.store_app_blocks', 'select')
    or has_column_privilege('authenticated', 'public.store_app_blocks', 'hidden_by', 'select') then raise exception '1: privileges'; end if;

  -- 2. For both choices of the owner: hide, edit the reason, refuse the owner, release.
  foreach choice in array array[true, false] loop
    perform set_config('request.jwt.claim.sub', owner::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    perform public.store_set_show_in_app(store, choice);
    perform set_config('request.jwt.claim.sub', sales::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', sales, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    foreach bad in array array['', '    ', 'abc', repeat('x', 301)] loop
      refused := false;
      begin perform public.admin_set_store_app_hidden(store, true, bad); exception when sqlstate '22023' then refused := true; end;
      if not refused then raise exception '2: reason accepted: %', left(bad, 10); end if;
    end loop;
    perform public.admin_set_store_app_hidden(store, true, 'Anh mon khong dung');
    perform public.admin_set_store_app_hidden(store, true, 'Anh mon sai, can sua');
    if (select show_in_app from public.stores where id = store) then raise exception '2: still shown'; end if;
    if (select b.reason from public.store_app_blocks b where b.store_id = store) <> 'Anh mon sai, can sua' then raise exception '2: reason not edited'; end if;
    if (select count(*) from public.get_nearby_stores(5.5, 100.5, 5000, 10) x where x.store_id = store) <> 0 then raise exception '2: nearby'; end if;

    perform set_config('request.jwt.claim.sub', owner::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', owner, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    refused := false;
    begin perform public.store_set_show_in_app(store, true); exception when sqlstate 'P0001' then refused := sqlerrm = 'store_hidden_by_platform'; end;
    if not refused then raise exception '2: the owner brought the store back'; end if;
    set local role authenticated;
    if (select count(b.reason) from public.store_app_blocks b where b.store_id = store) <> 1 then raise exception '2: the owner cannot read the reason'; end if;
    reset role;
    perform set_config('request.jwt.claim.sub', other::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    set local role authenticated;
    if (select count(b.reason) from public.store_app_blocks b where b.store_id = store) <> 0 then raise exception '2: an outsider reads the reason'; end if;
    reset role;

    perform set_config('request.jwt.claim.sub', sales::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', sales, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform public.admin_set_store_app_hidden(store, false);
    perform public.admin_set_store_app_hidden(store, false);
    if (select show_in_app from public.stores where id = store) is distinct from choice then raise exception '2: choice % not restored', choice; end if;
    if (select count(*) from public.get_nearby_stores(5.5, 100.5, 5000, 10) x where x.store_id = store) <> choice::int then raise exception '2: nearby after release'; end if;
  end loop;
end $$;
rollback;
select 'admin_app_visibility ok' as result;
