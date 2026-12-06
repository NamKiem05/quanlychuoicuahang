-- Run only on GrowDesk Test after 202612040006_staff_storage_access.sql; everything is rolled back.
-- Three staff members (support, content, finance) try the Storage objects of the admin areas:
-- chat files need chat.manage, theme images content.manage, logo/favicon system.manage.
-- Results are kept in a session setting (test.storage_results), not a temporary table: the SQL
-- Editor does not let the authenticated role reach a temporary table created by postgres.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('6b000000-0000-4000-8000-000000000001', 'storage-support@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('6b000000-0000-4000-8000-000000000002', 'storage-content@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('6b000000-0000-4000-8000-000000000003', 'storage-finance@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('6c000000-0000-4000-8000-000000000001', '6b000000-0000-4000-8000-000000000001', now(), now()),
  ('6c000000-0000-4000-8000-000000000002', '6b000000-0000-4000-8000-000000000002', now(), now()),
  ('6c000000-0000-4000-8000-000000000003', '6b000000-0000-4000-8000-000000000003', now(), now());
insert into public.platform_staff_roles (user_id, role_code) values
  ('6b000000-0000-4000-8000-000000000001', 'support_admin'),
  ('6b000000-0000-4000-8000-000000000002', 'content_admin'),
  ('6b000000-0000-4000-8000-000000000003', 'finance_admin');
-- A chat file already sent, to read back.
insert into storage.objects (bucket_id, name, owner_id) values ('store-chat-files', '6d000000-0000-4000-8000-000000000001/anh.png', 'someone');

-- Policies are in place.
do $$
begin
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and policyname in ('store_chat_files_staff_read', 'store_chat_files_staff_insert', 'platform_assets_theme_staff_insert', 'platform_assets_brand_staff_insert')) <> 4 then
    raise exception 'staff storage policies missing';
  end if;
end;
$$;
select set_config('test.storage_results', '{}', true);

set local role authenticated;

-- Each block signs in as one staff member, tries every object and records allowed / refused.
do $$
declare
  staff jsonb := '[
    {"who": "support", "sub": "6b000000-0000-4000-8000-000000000001", "session": "6c000000-0000-4000-8000-000000000001"},
    {"who": "content", "sub": "6b000000-0000-4000-8000-000000000002", "session": "6c000000-0000-4000-8000-000000000002"},
    {"who": "finance", "sub": "6b000000-0000-4000-8000-000000000003", "session": "6c000000-0000-4000-8000-000000000003"}
  ]';
  attempts jsonb := '[
    ["store-chat-files", "6d000000-0000-4000-8000-000000000001/moi.png"],
    ["store-chat-files", "khong-phai-cua-hang/x.png"],
    ["platform-assets", "theme-studio/abc/x.png"],
    ["platform-assets", "logo/x.png"],
    ["platform-assets", "favicon/x.png"]
  ]';
  person jsonb;
  attempt jsonb;
  results jsonb := '{}';
  allowed boolean;
begin
  for person in select * from jsonb_array_elements(staff) loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', person ->> 'sub', 'session_id', person ->> 'session', 'role', 'authenticated')::text, true);
    for attempt in select * from jsonb_array_elements(attempts) loop
      begin
        insert into storage.objects (bucket_id, name, owner_id)
        -- Unique object name per person, folder unchanged: ".../moi.png" -> ".../support-moi.png".
        values (attempt ->> 0, regexp_replace(attempt ->> 1, '([^/]+)$', (person ->> 'who') || '-\1'), auth.uid()::text);
        allowed := true;
      exception when insufficient_privilege then
        allowed := false;
      end;
      results := results || jsonb_build_object((person ->> 'who') || '|' || (attempt ->> 0) || ':' || (attempt ->> 1), allowed);
    end loop;
    results := results || jsonb_build_object((person ->> 'who') || '|read chat file',
      exists (select 1 from storage.objects where bucket_id = 'store-chat-files' and name = '6d000000-0000-4000-8000-000000000001/anh.png'));
  end loop;
  perform set_config('test.storage_results', results::text, true);
end;
$$;

reset role;

do $$
declare
  results jsonb := current_setting('test.storage_results')::jsonb;
  expected jsonb := '{
    "support|store-chat-files:6d000000-0000-4000-8000-000000000001/moi.png": true,
    "support|store-chat-files:khong-phai-cua-hang/x.png": false,
    "support|platform-assets:theme-studio/abc/x.png": false,
    "support|platform-assets:logo/x.png": false,
    "support|platform-assets:favicon/x.png": false,
    "support|read chat file": true,
    "content|store-chat-files:6d000000-0000-4000-8000-000000000001/moi.png": false,
    "content|store-chat-files:khong-phai-cua-hang/x.png": false,
    "content|platform-assets:theme-studio/abc/x.png": true,
    "content|platform-assets:logo/x.png": false,
    "content|platform-assets:favicon/x.png": false,
    "content|read chat file": false,
    "finance|store-chat-files:6d000000-0000-4000-8000-000000000001/moi.png": false,
    "finance|store-chat-files:khong-phai-cua-hang/x.png": false,
    "finance|platform-assets:theme-studio/abc/x.png": false,
    "finance|platform-assets:logo/x.png": false,
    "finance|platform-assets:favicon/x.png": false,
    "finance|read chat file": false
  }';
  key text;
begin
  for key in select jsonb_object_keys(expected) loop
    if not results ? key then raise exception 'not tried: %', key; end if;
    if results -> key <> expected -> key then
      raise exception '%: expected %, got %', key, expected -> key, results -> key;
    end if;
  end loop;
end;
$$;

select 'staff_storage_access: all checks passed' as result;
rollback;
