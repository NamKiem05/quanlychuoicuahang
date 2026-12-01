-- Run only on GrowDesk Test after 202612010005_legal_notifications_reports_drafts.sql, while the payment
-- policy has never been published there; everything is rolled back.
-- Checks: seeded drafts, legal notifications (once per version, every store), the acceptance summary
-- and the acceptance log (admin only, email search treats % and _ literally, paging limits).
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('52000000-0000-4000-8000-000000000001', 'legal5-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('52000000-0000-4000-8000-000000000002', 'legal5-merchant@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into public.platform_admins (user_id) values ('52000000-0000-4000-8000-000000000001');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('55000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000001', now(), now()),
  ('55000000-0000-4000-8000-000000000002', '52000000-0000-4000-8000-000000000002', now(), now());

-- A store owned by the merchant, so the merchant counts as a dashboard user.
do $$
declare
  owner uuid := '52000000-0000-4000-8000-000000000002';
  category uuid;
  store uuid;
begin
  insert into public.business_categories (name, slug, merchandise_mode)
    values ('Legal test ' || owner::text, 'legal-test-' || left(replace(owner::text, '-', ''), 12), 'food') returning id into category;
  insert into public.stores (created_by, billing_owner_id, name, slug, status, accepts_orders, business_category_id)
    values (owner, owner, 'Legal test', 'legal-test-' || left(replace(gen_random_uuid()::text, '-', ''), 12), 'active', false, category)
    returning id into store;
  insert into public.store_members (store_id, user_id, role) values (store, owner, 'owner') on conflict do nothing;

  -- 1. Seeded drafts: present for the terms and the privacy policy whenever an admin existed when the
  --    migration ran, marked as needing review.
  if exists (select 1 from public.platform_admins where user_id <> '52000000-0000-4000-8000-000000000001') then
    if (select count(*) from public.legal_document_versions v join public.legal_documents d on d.id = v.document_id
        where d.document_type in ('terms_of_service', 'privacy_policy') and v.content::text like '%Cần bổ sung%') <> 2 then
      raise exception '1: seeded drafts missing';
    end if;
    if not exists (select 1 from public.legal_document_events where action = 'draft_created' and detail ->> 'source' = 'migration 202612010005') then
      raise exception '1: seeded drafts not logged';
    end if;
  end if;
end; $$;

-- 2. Admin publishes the payment policy (made to require acceptance for this test) and notifies stores.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000001","session_id":"55000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  payment uuid;
  saved record;
  published record;
  notice uuid;
  refused boolean;
  row_summary record;
begin
  select id into strict payment from public.legal_documents where document_type = 'payment_policy';
  perform set_config('legal_test.payment', payment::text, true);
  perform public.admin_update_legal_document(payment, 'Chính sách thanh toán', '', true, 'active');
  select * into strict saved from public.admin_save_legal_draft(payment, 'Chính sách thanh toán',
    '{"sections":[{"id":"phi","title":"Phí dịch vụ","body":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Phí"}]}]}}]}');
  select * into strict published from public.admin_publish_legal_draft(payment, saved.updated_at, 'major', 'Ban hành chính sách thanh toán', true);
  perform set_config('legal_test.payment_v1', published.version_id::text, true);

  notice := public.admin_notify_legal_version(published.version_id);
  if not exists (select 1 from public.platform_notifications where id = notice and category = 'legal' and audience = 'all'
      and body like '%/phap-ly/chinh-sach-thanh-toan%' and body like '%đồng ý với phiên bản mới%') then
    raise exception '2: legal notification not created as expected';
  end if;
  if (select count(*) from public.platform_notification_recipients where notification_id = notice) <> (select count(*) from public.stores) then
    raise exception '2: notification did not reach every store';
  end if;
  refused := false;
  begin perform public.admin_notify_legal_version(published.version_id);
  exception when others then refused := sqlerrm = 'legal_already_notified'; end;
  if not refused then raise exception '2: version notified twice'; end if;

  select * into strict row_summary from public.admin_legal_acceptance_summary() where document_id = payment;
  perform set_config('legal_test.accepted_before', row_summary.accepted_count::text, true);
  if row_summary.version_id <> published.version_id or row_summary.required_version_number <> 1 or row_summary.subject_count < 1 then
    raise exception '2: summary %', row_summary;
  end if;

  refused := false;
  begin perform 1 from public.admin_legal_acceptances(page_size => 0);
  exception when others then refused := sqlerrm = 'legal_invalid_page'; end;
  if not refused then raise exception '2: page size 0 accepted'; end if;
end; $$;
reset role;

-- 3. The merchant cannot use the admin reports, then accepts the payment policy.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000002","session_id":"55000000-0000-4000-8000-000000000002"}', true);
do $$
declare refused boolean;
begin
  refused := false;
  begin perform 1 from public.admin_legal_acceptances();
  exception when others then refused := sqlerrm = 'legal_admin_required'; end;
  if not refused then raise exception '3: merchant read the acceptance log'; end if;
  refused := false;
  begin perform 1 from public.admin_legal_acceptance_summary();
  exception when others then refused := sqlerrm = 'legal_admin_required'; end;
  if not refused then raise exception '3: merchant read the acceptance summary'; end if;
  refused := false;
  begin perform public.admin_notify_legal_version(current_setting('legal_test.payment_v1')::uuid);
  exception when others then refused := sqlerrm = 'legal_admin_required'; end;
  if not refused then raise exception '3: merchant sent a legal notification'; end if;
  if public.record_legal_decision(array[current_setting('legal_test.payment_v1')::uuid], 'accepted', '/chap-thuan') <> 1 then
    raise exception '3: acceptance not recorded';
  end if;
end; $$;
reset role;

-- 4. Admin sees the acceptance in the summary and the log; % and _ in the search are literal.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000001","session_id":"55000000-0000-4000-8000-000000000001"}', true);
do $$
declare
  payment uuid := current_setting('legal_test.payment')::uuid;
  found_row record;
begin
  if (select accepted_count from public.admin_legal_acceptance_summary() where document_id = payment)
      <> current_setting('legal_test.accepted_before')::bigint + 1 then
    raise exception '4: summary did not count the acceptance';
  end if;
  select * into strict found_row from public.admin_legal_acceptances(filter_document => payment, filter_email => 'legal5-merchant');
  if found_row.email <> 'legal5-merchant@example.invalid' or found_row.version_number <> 1 or found_row.decision <> 'accepted' or found_row.total_count <> 1 then
    raise exception '4: acceptance log row %', found_row;
  end if;
  if exists (select 1 from public.admin_legal_acceptances(filter_document => payment, filter_email => '%')) then
    raise exception '4: %% in the search matched every email';
  end if;
  if exists (select 1 from public.admin_legal_acceptances(filter_document => payment, filter_decision => 'declined')) then
    raise exception '4: decision filter ignored';
  end if;
end; $$;
reset role;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'legal_admin_tools: all checks passed' as result;
rollback;
