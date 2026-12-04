-- Run only on GrowDesk Test after 202612040001_admin_account_audit.sql; everything is rolled back.
-- Checks: the server (service role) can record an action and rows cannot be changed; only known
-- actions are accepted; platform admins can read the audit, other signed-in users cannot read nor write it.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('81000000-0000-4000-8000-000000000001', 'audit-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('81000000-0000-4000-8000-000000000002', 'audit-user@example.invalid', now(), '{}', '{}');
insert into public.platform_admins (user_id) values ('81000000-0000-4000-8000-000000000001');

set local role service_role;
do $$
declare refused boolean := false;
begin
  -- 1. The server records actions.
  insert into public.admin_account_audit (actor_id, actor_email, target_user_id, target_email, action) values
    ('81000000-0000-4000-8000-000000000001', 'audit-admin@example.invalid', '81000000-0000-4000-8000-000000000002', 'audit-user@example.invalid', 'suspended'),
    ('81000000-0000-4000-8000-000000000001', 'audit-admin@example.invalid', '81000000-0000-4000-8000-000000000002', 'audit-user@example.invalid', 'reactivated');

  -- 2. An unknown action is rejected.
  begin
    insert into public.admin_account_audit (target_user_id, action) values ('81000000-0000-4000-8000-000000000002', 'deleted');
  exception when check_violation then refused := true;
  end;
  if not refused then raise exception '2: unknown action accepted'; end if;

  -- 3. Recorded rows cannot be changed, even by the server.
  refused := false;
  begin
    update public.admin_account_audit set action = 'created' where target_user_id = '81000000-0000-4000-8000-000000000002';
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception '3: audit row updated'; end if;
end $$;
reset role;

-- 4. A regular signed-in user cannot read nor write the audit.
set local role authenticated;
set local request.jwt.claims = '{"sub":"81000000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$
declare refused boolean := false;
begin
  if exists (select 1 from public.admin_account_audit) then raise exception '4: regular user read the audit'; end if;
  begin
    insert into public.admin_account_audit (target_user_id, action) values ('81000000-0000-4000-8000-000000000002', 'suspended');
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception '4: regular user wrote the audit'; end if;
end $$;
reset role;

-- 5. A platform admin can read it.
set local role authenticated;
set local request.jwt.claims = '{"sub":"81000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
begin
  if (select count(*) from public.admin_account_audit where target_user_id = '81000000-0000-4000-8000-000000000002') <> 2 then
    raise exception '5: admin cannot read the audit';
  end if;
end $$;
reset role;

select 'admin_account_audit: all checks passed' as result;
rollback;
