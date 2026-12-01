-- Run only on GrowDesk Test after 202612010004_legal_documents.sql, before any legal document has been
-- published there; everything is rolled back.
-- Checks: who can read and write, draft conflicts, publishing rules, immutability of published versions
-- and acceptances, scheduled versions, re-acceptance, acceptance only for the current version and the
-- signed-in user, expired sessions, the signup trigger and archiving.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('51000000-0000-4000-8000-000000000001', 'legal-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('51000000-0000-4000-8000-000000000002', 'legal-merchant@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('51000000-0000-4000-8000-000000000003', 'legal-other@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into public.platform_admins (user_id) values ('51000000-0000-4000-8000-000000000001');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('54000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', now(), now()),
  ('54000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000002', now(), now()),
  ('54000000-0000-4000-8000-000000000003', '51000000-0000-4000-8000-000000000003', now(), now());

-- 1. Anonymous: nothing published yet, no table access, no admin functions.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare denied boolean;
begin
  if exists (select 1 from public.legal_public_document('dieu-khoan-dich-vu')) then raise exception '1: anon sees an unpublished document'; end if;
  if exists (select 1 from public.legal_public_documents()) then raise exception '1: public list is not empty'; end if;
  denied := false;
  begin perform 1 from public.legal_document_versions; exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception '1: anon can read legal_document_versions'; end if;
  denied := false;
  begin perform public.admin_save_legal_draft(gen_random_uuid(), 'Thử', '{"sections":[]}');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception '1: anon can call admin_save_legal_draft'; end if;
  denied := false;
  begin perform public.record_legal_decision(array[gen_random_uuid()], 'accepted', '/x');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception '1: anon can call record_legal_decision'; end if;
end; $$;
reset role;

-- 2. A merchant is not an admin: no drafts, no hidden rows.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000002","session_id":"54000000-0000-4000-8000-000000000002"}', true);
do $$
declare refused boolean;
begin
  refused := false;
  begin perform public.admin_save_legal_draft(gen_random_uuid(), 'Thử', '{"sections":[]}');
  exception when others then refused := sqlerrm = 'legal_admin_required'; end;
  if not refused then raise exception '2: merchant could save a draft'; end if;
  if (select count(*) from public.legal_documents) <> 0 then raise exception '2: merchant can list legal documents'; end if;
  if exists (select 1 from public.my_pending_legal_versions()) then raise exception '2: pending before anything is published'; end if;
end; $$;
reset role;

-- 3. Admin: draft validation and conflicts, publishing rules, version 1.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000001","session_id":"54000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  terms uuid;
  saved record;
  published record;
  refused boolean;
  content_one jsonb := '{"sections":[{"id":"pham-vi","title":"Phạm vi","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Bản một"}]}]}}]}';
begin
  select id into strict terms from public.legal_documents where document_type = 'terms_of_service';
  perform set_config('legal_test.terms', terms::text, true);
  -- The seeded draft (migration 202612010005) is set aside for this test; the rollback restores it.
  select * into saved from public.legal_document_versions where document_id = terms and status = 'draft';
  if found then perform public.admin_discard_legal_draft(terms, saved.updated_at); end if;

  refused := false;
  begin perform public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ', '{"sections":[{"id":"Sai Id","title":"x","body":{"type":"doc"}}]}');
  exception when others then refused := sqlerrm = 'legal_invalid_content'; end;
  if not refused then raise exception '3: invalid section id accepted'; end if;
  refused := false;
  begin perform public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ', '{"sections":[{"id":"a","title":"A","body":{"type":"doc"}},{"id":"a","title":"B","body":{"type":"doc"}}]}');
  exception when others then refused := sqlerrm = 'legal_invalid_content'; end;
  if not refused then raise exception '3: duplicate section id accepted'; end if;

  select * into strict saved from public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ', content_one);
  refused := false;
  begin perform public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ', content_one);
  exception when others then refused := sqlerrm = 'legal_draft_conflict'; end;
  if not refused then raise exception '3: second draft created without the current draft time'; end if;
  refused := false;
  begin perform public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ', content_one, saved.updated_at - interval '1 second');
  exception when others then refused := sqlerrm = 'legal_draft_conflict'; end;
  if not refused then raise exception '3: stale draft time accepted'; end if;
  select * into strict saved from public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ', content_one, saved.updated_at);

  refused := false;
  begin perform public.admin_publish_legal_draft(terms, saved.updated_at, 'minor', '', true);
  exception when others then refused := sqlerrm = 'legal_reacceptance_requires_major'; end;
  if not refused then raise exception '3: minor change asked for re-acceptance'; end if;
  refused := false;
  begin perform public.admin_publish_legal_draft(terms, saved.updated_at, 'major', 'ngắn', false);
  exception when others then refused := sqlerrm = 'legal_change_summary_required'; end;
  if not refused then raise exception '3: major change without a summary'; end if;
  refused := false;
  begin perform public.admin_publish_legal_draft(terms, saved.updated_at, 'major', 'Ban hành lần đầu', false, now() - interval '1 day');
  exception when others then refused := sqlerrm = 'legal_effective_in_past'; end;
  if not refused then raise exception '3: back-dated version accepted'; end if;

  select * into strict published from public.admin_publish_legal_draft(terms, saved.updated_at, 'major', 'Ban hành lần đầu', false);
  if published.version_number <> 1 then raise exception '3: first version number is %', published.version_number; end if;
  perform set_config('legal_test.v1', published.version_id::text, true);
  if exists (select 1 from public.legal_document_versions where document_id = terms and status = 'draft') then raise exception '3: draft left after publishing'; end if;
  if (select count(*) from public.legal_document_events where document_id = terms and action = 'published') <> 1 then raise exception '3: publish not logged'; end if;
end; $$;
reset role;

-- 4. A published version cannot be changed or deleted, even by the database owner.
do $$
declare refused boolean;
begin
  refused := false;
  begin update public.legal_document_versions set title = 'Sửa lén' where id = current_setting('legal_test.v1')::uuid;
  exception when others then refused := sqlerrm = 'legal_version_immutable'; end;
  if not refused then raise exception '4: published version was updated'; end if;
  refused := false;
  begin delete from public.legal_document_versions where id = current_setting('legal_test.v1')::uuid;
  exception when others then refused := sqlerrm = 'legal_version_immutable'; end;
  if not refused then raise exception '4: published version was deleted'; end if;
end; $$;

-- 5. Anonymous now reads version 1.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare page record;
begin
  select * into strict page from public.legal_public_document('dieu-khoan-dich-vu');
  if page.version_number <> 1 or page.content::text not like '%Bản một%' then raise exception '5: public page shows %', page.version_number; end if;
  if (select count(*) from public.legal_public_documents()) <> 1 then raise exception '5: public list should hold one document'; end if;
end; $$;
reset role;

-- 6. Merchant: version 1 is pending; accepting is idempotent and only for oneself.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000002","session_id":"54000000-0000-4000-8000-000000000002"}', true);
do $$
declare
  v1 uuid := current_setting('legal_test.v1')::uuid;
  refused boolean;
begin
  if (select count(*) from public.my_pending_legal_versions() where version_id = v1) <> 1 then raise exception '6: version 1 not pending'; end if;
  refused := false;
  begin perform public.record_legal_decision(array[v1], 'accepted', 'https://evil.example');
  exception when others then refused := sqlerrm = 'legal_invalid_source'; end;
  if not refused then raise exception '6: external source accepted'; end if;
  if public.record_legal_decision(array[v1], 'accepted', '/chap-thuan', '{"button":"Tôi đồng ý"}') <> 1 then raise exception '6: acceptance not recorded'; end if;
  if public.record_legal_decision(array[v1], 'accepted', '/chap-thuan') <> 0 then raise exception '6: duplicate acceptance recorded'; end if;
  if exists (select 1 from public.my_pending_legal_versions()) then raise exception '6: still pending after accepting'; end if;
  if (select count(*) from public.legal_acceptances where user_id = '51000000-0000-4000-8000-000000000002') <> 1 then raise exception '6: merchant cannot see own acceptance'; end if;
  refused := false;
  begin insert into public.legal_acceptances (user_id, document_id, version_id, decision, method, source)
    values ('51000000-0000-4000-8000-000000000003', current_setting('legal_test.terms')::uuid, v1, 'accepted', 'acceptance_page', '/x');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: direct insert for another user allowed'; end if;
  refused := false;
  begin update public.legal_acceptances set decision = 'declined' where user_id = '51000000-0000-4000-8000-000000000002';
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: acceptance could be updated through the API'; end if;
end; $$;
reset role;

-- 7. Another user sees none of the merchant's acceptances and still has version 1 pending.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000003","session_id":"54000000-0000-4000-8000-000000000003"}', true);
do $$
begin
  if (select count(*) from public.legal_acceptances) <> 0 then raise exception '7: other user reads acceptances of someone else'; end if;
  if (select count(*) from public.my_pending_legal_versions()) <> 1 then raise exception '7: version 1 should be pending'; end if;
end; $$;
reset role;

-- 8. Admin: version 2 asks for re-acceptance, version 3 is scheduled, an earlier date is refused,
--    restoring copies an old version into a new draft.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000001","session_id":"54000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  terms uuid := current_setting('legal_test.terms')::uuid;
  saved record;
  published record;
  refused boolean;
begin
  select * into strict saved from public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ',
    '{"sections":[{"id":"pham-vi","title":"Phạm vi","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Bản hai"}]}]}}]}');
  select * into strict published from public.admin_publish_legal_draft(terms, saved.updated_at, 'major', 'Thay đổi phạm vi xử lý dữ liệu', true);
  if published.version_number <> 2 then raise exception '8: second version number is %', published.version_number; end if;
  perform set_config('legal_test.v2', published.version_id::text, true);

  select * into strict saved from public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ',
    '{"sections":[{"id":"pham-vi","title":"Phạm vi","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Bản ba"}]}]}}]}');
  select * into strict published from public.admin_publish_legal_draft(terms, saved.updated_at, 'minor', 'Sửa chính tả', false, now() + interval '2 days');
  perform set_config('legal_test.v3', published.version_id::text, true);

  select * into strict saved from public.admin_save_legal_draft(terms, 'Điều khoản dịch vụ',
    '{"sections":[{"id":"pham-vi","title":"Phạm vi","body":{"type":"doc"}}]}');
  refused := false;
  begin perform public.admin_publish_legal_draft(terms, saved.updated_at, 'minor', '', false, now() + interval '1 day');
  exception when others then refused := sqlerrm = 'legal_effective_before_previous'; end;
  if not refused then raise exception '8: version effective before the scheduled one accepted'; end if;
  perform public.admin_discard_legal_draft(terms, saved.updated_at);

  select * into strict saved from public.admin_restore_legal_version(current_setting('legal_test.v1')::uuid);
  if not exists (select 1 from public.legal_document_versions where id = saved.version_id and status = 'draft'
    and restored_from_version_id = current_setting('legal_test.v1')::uuid and content::text like '%Bản một%') then
    raise exception '8: restore did not copy version 1 into a draft';
  end if;
  refused := false;
  begin perform public.admin_restore_legal_version(current_setting('legal_test.v1')::uuid);
  exception when others then refused := sqlerrm = 'legal_draft_exists'; end;
  if not refused then raise exception '8: restore overwrote an existing draft'; end if;
  perform public.admin_discard_legal_draft(terms, saved.updated_at);
end; $$;
reset role;

-- 9. Anonymous: version 2 is current, version 3 stays hidden until it takes effect, version 1 is archived history.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare page record;
begin
  select * into strict page from public.legal_public_document('dieu-khoan-dich-vu');
  if page.version_number <> 2 or page.upcoming_effective_at is null then raise exception '9: current page is version % (upcoming %)', page.version_number, page.upcoming_effective_at; end if;
  if exists (select 1 from public.legal_public_document('dieu-khoan-dich-vu', 3)) then raise exception '9: scheduled version is public'; end if;
  if not exists (select 1 from public.legal_public_document('dieu-khoan-dich-vu', 1)) then raise exception '9: version 1 is not readable'; end if;
end; $$;
reset role;

-- 10. Merchant: version 2 asks for re-acceptance; only the current version can be accepted.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000002","session_id":"54000000-0000-4000-8000-000000000002"}', true);
do $$
declare refused boolean;
begin
  if (select count(*) from public.my_pending_legal_versions() where version_id = current_setting('legal_test.v2')::uuid) <> 1 then
    raise exception '10: re-acceptance of version 2 not requested';
  end if;
  refused := false;
  begin perform public.record_legal_decision(array[current_setting('legal_test.v1')::uuid], 'accepted', '/chap-thuan');
  exception when others then refused := sqlerrm = 'legal_version_not_current'; end;
  if not refused then raise exception '10: old version accepted'; end if;
  refused := false;
  begin perform public.record_legal_decision(array[current_setting('legal_test.v3')::uuid], 'accepted', '/chap-thuan');
  exception when others then refused := sqlerrm = 'legal_version_not_current'; end;
  if not refused then raise exception '10: scheduled version accepted'; end if;
  if public.record_legal_decision(array[current_setting('legal_test.v2')::uuid], 'accepted', '/chap-thuan') <> 1 then raise exception '10: version 2 not recorded'; end if;
  if exists (select 1 from public.my_pending_legal_versions()) then raise exception '10: still pending after accepting version 2'; end if;
end; $$;
reset role;

-- 11. Expired or unknown session: neither users nor admins can act.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000003","session_id":"54000000-0000-4000-8000-0000000000ff"}', true);
do $$
declare refused boolean := false;
begin
  begin perform public.record_legal_decision(array[current_setting('legal_test.v2')::uuid], 'accepted', '/chap-thuan');
  exception when others then refused := sqlerrm = 'legal_session_required'; end;
  if not refused then raise exception '11: decision recorded without a live session'; end if;
end; $$;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000001","session_id":"54000000-0000-4000-8000-0000000000ff"}', true);
do $$
declare refused boolean := false;
begin
  begin perform public.admin_save_legal_draft(current_setting('legal_test.terms')::uuid, 'Điều khoản dịch vụ', '{"sections":[]}');
  exception when others then refused := sqlerrm = 'legal_admin_required'; end;
  if not refused then raise exception '11: admin acted without a live session'; end if;
end; $$;
reset role;

-- 12. Signup trigger: records the current version only; bad input never blocks signup.
--     Acceptances cannot be changed or deleted, even by the database owner.
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('51000000-0000-4000-8000-000000000004', 'legal-signup@example.invalid', now(), '{"created_by_platform_admin":true}',
    jsonb_build_object('legal_acceptance', jsonb_build_object('version_ids', jsonb_build_array(current_setting('legal_test.v2')),
      'statement', 'Tôi đồng ý với Điều khoản dịch vụ', 'client_time', '2026-12-01T10:00:00Z'))),
  ('51000000-0000-4000-8000-000000000005', 'legal-garbage@example.invalid', now(), '{"created_by_platform_admin":true}',
    '{"legal_acceptance":{"version_ids":["not-a-uuid"]}}'),
  ('51000000-0000-4000-8000-000000000006', 'legal-old@example.invalid', now(), '{"created_by_platform_admin":true}',
    jsonb_build_object('legal_acceptance', jsonb_build_object('version_ids', jsonb_build_array(current_setting('legal_test.v1')))));
do $$
declare refused boolean;
begin
  if not exists (select 1 from public.legal_acceptances where user_id = '51000000-0000-4000-8000-000000000004'
    and version_id = current_setting('legal_test.v2')::uuid and method = 'signup_form' and decision = 'accepted') then
    raise exception '12: signup acceptance not recorded';
  end if;
  if exists (select 1 from public.legal_acceptances where user_id in ('51000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000006')) then
    raise exception '12: invalid or old version recorded at signup';
  end if;
  refused := false;
  begin update public.legal_acceptances set decision = 'declined' where user_id = '51000000-0000-4000-8000-000000000004';
  exception when others then refused := sqlerrm = 'legal_acceptance_immutable'; end;
  if not refused then raise exception '12: acceptance updated'; end if;
  refused := false;
  begin delete from public.legal_acceptances where user_id = '51000000-0000-4000-8000-000000000004';
  exception when others then refused := sqlerrm = 'legal_acceptance_immutable'; end;
  if not refused then raise exception '12: acceptance deleted'; end if;
end; $$;

-- 13. Archiving hides the document from the public and from pending lists.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000001","session_id":"54000000-0000-4000-8000-000000000001"}', true);
select public.admin_update_legal_document(current_setting('legal_test.terms')::uuid, 'Điều khoản dịch vụ', '', true, 'archived');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"51000000-0000-4000-8000-000000000003","session_id":"54000000-0000-4000-8000-000000000003"}', true);
do $$
begin
  if exists (select 1 from public.my_pending_legal_versions()) then raise exception '13: archived document still pending'; end if;
  if exists (select 1 from public.legal_public_document('dieu-khoan-dich-vu')) then raise exception '13: archived document still public'; end if;
end; $$;
reset role;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'legal_documents: all 13 checks passed' as result;
rollback;
