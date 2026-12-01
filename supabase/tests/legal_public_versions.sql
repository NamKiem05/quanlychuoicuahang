-- Run only on GrowDesk Test after 202612010007_legal_public_versions.sql, while the cookie policy has
-- never been published there; everything is rolled back.
-- Checks: anonymous visitors list only versions already in effect, never drafts or scheduled ones,
-- and nothing for an archived document.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('57000000-0000-4000-8000-000000000001', 'legal7-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}');
insert into public.platform_admins (user_id) values ('57000000-0000-4000-8000-000000000001');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('58000000-0000-4000-8000-000000000001', '57000000-0000-4000-8000-000000000001', now(), now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"57000000-0000-4000-8000-000000000001","session_id":"58000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  cookie uuid;
  saved record;
  body jsonb := '{"sections":[{"id":"cookie","title":"Cookie","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Nội dung"}]}]}}]}';
begin
  select id into strict cookie from public.legal_documents where document_type = 'cookie_policy';
  perform set_config('legal_test.cookie', cookie::text, true);
  select * into strict saved from public.admin_save_legal_draft(cookie, 'Chính sách cookie', body);
  perform public.admin_publish_legal_draft(cookie, saved.updated_at, 'minor', '', false);
  select * into strict saved from public.admin_save_legal_draft(cookie, 'Chính sách cookie', body);
  perform public.admin_publish_legal_draft(cookie, saved.updated_at, 'minor', 'Bản lên lịch', false, now() + interval '3 days');
  perform public.admin_save_legal_draft(cookie, 'Chính sách cookie', body);
end; $$;
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  if (select array_agg(version_number order by version_number) from public.legal_public_versions('chinh-sach-cookie')) <> array[1] then
    raise exception 'public list should hold version 1 only, not the scheduled version or the draft';
  end if;
  if exists (select 1 from public.legal_public_versions('khong-ton-tai')) then raise exception 'unknown slug returned rows'; end if;
end; $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"57000000-0000-4000-8000-000000000001","session_id":"58000000-0000-4000-8000-000000000001"}', true);
select public.admin_update_legal_document(current_setting('legal_test.cookie')::uuid, 'Chính sách cookie', '', false, 'archived');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  if exists (select 1 from public.legal_public_versions('chinh-sach-cookie')) then raise exception 'archived document still lists versions'; end if;
end; $$;
reset role;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'legal_public_versions: all checks passed' as result;
rollback;
