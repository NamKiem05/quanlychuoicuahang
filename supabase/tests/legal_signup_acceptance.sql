-- Run only on GrowDesk Test after 202612010008_legal_signup_acceptance.sql, while the privacy policy has
-- never been published there; everything is rolled back.
-- Checks: the signup form's list of required versions, a signup that sends them leaves nothing pending,
-- a signup without them is asked on /chap-thuan, and "chap-thuan" is a reserved store slug.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('59000000-0000-4000-8000-000000000001', 'legal8-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}');
insert into public.platform_admins (user_id) values ('59000000-0000-4000-8000-000000000001');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('5a000000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-000000000001', now(), now());

-- The admin publishes the privacy policy (requires acceptance) from a fresh draft.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000001","session_id":"5a000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  privacy uuid;
  draft record;
  saved record;
  body jsonb := '{"sections":[{"id":"du-lieu","title":"Dữ liệu","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Nội dung"}]}]}}]}';
begin
  select id into strict privacy from public.legal_documents where document_type = 'privacy_policy';
  select v.id, v.updated_at into draft from public.legal_document_versions v where v.document_id = privacy and v.status = 'draft';
  if found then perform public.admin_discard_legal_draft(privacy, draft.updated_at); end if;
  select * into strict saved from public.admin_save_legal_draft(privacy, 'Chính sách bảo mật', body);
  perform public.admin_publish_legal_draft(privacy, saved.updated_at, 'major', 'Ban hành chính sách bảo mật', false);
end; $$;
reset role;

-- 1. Anonymous signup form sees the privacy policy version; the merchant who sends it has nothing pending.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare ids jsonb;
begin
  select jsonb_agg(version_id) into ids from public.legal_signup_requirements() where document_type = 'privacy_policy';
  if jsonb_array_length(coalesce(ids, '[]')) <> 1 then raise exception '1: signup requirements missing the privacy policy'; end if;
  perform set_config('legal_test.ids', (select jsonb_agg(version_id)::text from public.legal_signup_requirements()), true);
end; $$;
reset role;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('59000000-0000-4000-8000-000000000002', 'legal8-form@example.invalid', now(), '{"created_by_platform_admin":true}',
    jsonb_build_object('legal_acceptance', jsonb_build_object('version_ids', current_setting('legal_test.ids')::jsonb,
      'statement', 'Tôi đã đọc và đồng ý với Chính sách bảo mật.', 'client_time', '2026-12-01T10:00:00Z'))),
  ('59000000-0000-4000-8000-000000000003', 'legal8-oauth@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('5a000000-0000-4000-8000-000000000002', '59000000-0000-4000-8000-000000000002', now(), now()),
  ('5a000000-0000-4000-8000-000000000003', '59000000-0000-4000-8000-000000000003', now(), now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000002","session_id":"5a000000-0000-4000-8000-000000000002"}', true);
do $$
begin
  if exists (select 1 from public.my_pending_legal_versions()) then raise exception '1: signup with the form still has documents pending'; end if;
end; $$;
reset role;

-- 2. A signup without the form (Google/Facebook) must accept on /chap-thuan.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"59000000-0000-4000-8000-000000000003","session_id":"5a000000-0000-4000-8000-000000000003"}', true);
do $$
begin
  if not exists (select 1 from public.my_pending_legal_versions() where document_type = 'privacy_policy') then
    raise exception '2: signup without the form has nothing pending';
  end if;
end; $$;
reset role;

-- 3. "chap-thuan" is reserved for stores.
do $$
declare
  target uuid;
  refused boolean := false;
begin
  if not public.is_reserved_store_slug('chap-thuan') or not public.is_reserved_store_slug('phap-ly') then
    raise exception '3: reserved slug list lost an entry';
  end if;
  select id into target from public.stores order by created_at limit 1;
  if target is not null then
    begin update public.stores set slug = 'chap-thuan' where id = target;
    exception when others then refused := sqlerrm = 'reserved_store_slug'; end;
    if not refused then raise exception '3: a store was renamed to chap-thuan'; end if;
  end if;
end; $$;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'legal_signup_acceptance: all checks passed' as result;
rollback;
