-- Run only on GrowDesk Test after 202612010006_legal_actor_names.sql; everything is rolled back.
-- Checks: admins see the names of people who acted on legal documents, never of other accounts, and
-- non-admins cannot call the function.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('53000000-0000-4000-8000-000000000001', 'legal6-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{"display_name":"Admin Sáu"}'),
  ('53000000-0000-4000-8000-000000000002', 'legal6-bystander@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into public.platform_admins (user_id) values ('53000000-0000-4000-8000-000000000001');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('56000000-0000-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001', now(), now()),
  ('56000000-0000-4000-8000-000000000002', '53000000-0000-4000-8000-000000000002', now(), now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"53000000-0000-4000-8000-000000000001","session_id":"56000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  admin_id uuid := '53000000-0000-4000-8000-000000000001';
  bystander uuid := '53000000-0000-4000-8000-000000000002';
  cookie uuid;
  refused boolean := false;
begin
  -- Before acting, the admin is not in the legal tables either.
  if exists (select 1 from public.admin_legal_actor_names(array[admin_id, bystander])) then
    raise exception 'names returned for people who never acted on legal documents';
  end if;
  select id into strict cookie from public.legal_documents where document_type = 'cookie_policy';
  perform public.admin_update_legal_document(cookie, 'Chính sách cookie', '', false, 'active');
  if (select email from public.admin_legal_actor_names(array[admin_id, bystander])) <> 'legal6-admin@example.invalid' then
    raise exception 'acting admin not returned, or bystander returned';
  end if;
  begin perform 1 from public.admin_legal_actor_names(array_fill(admin_id, array[201]));
  exception when others then refused := sqlerrm = 'legal_invalid_users'; end;
  if not refused then raise exception 'more than 200 ids accepted'; end if;
end; $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"53000000-0000-4000-8000-000000000002","session_id":"56000000-0000-4000-8000-000000000002"}', true);
do $$
declare refused boolean := false;
begin
  begin perform 1 from public.admin_legal_actor_names(array['53000000-0000-4000-8000-000000000001'::uuid]);
  exception when others then refused := sqlerrm = 'legal_admin_required'; end;
  if not refused then raise exception 'non-admin looked up names'; end if;
end; $$;
reset role;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'legal_actor_names: all checks passed' as result;
rollback;
