-- Storage for scoped platform staff (roles of 202612040004). Until now only full admins passed the
-- Storage policies of the admin areas, so a staff member could open a page but not its files:
--   * store-chat-files (Live Chat): chat.manage may read and send attachments of every store chat;
--   * platform-assets: content.manage may upload Theme Studio images (theme-studio/...), and
--     system.manage the platform logo and favicon (logo/..., favicon/...). Reading stays public.
-- support-ticket-files needs nothing: its staff policies use has_support_ticket_permission(), which
-- 202612040004 made "support.manage". Existing policies are kept; these are extra permissive ones,
-- still under the restrictive live-session policy (202611240001). No delete is opened.
begin;

do $$
begin
  if to_regprocedure('public.has_platform_permission(text)') is null then
    raise exception 'Run 202612040004_platform_role_permissions.sql first';
  end if;
end;
$$;

-- Live Chat files: <store id>/<file>. The folder must look like a store id; the chat staff serve
-- every store, so no per-store check (and no dependence on the stores RLS of the role).
drop policy if exists store_chat_files_staff_read on storage.objects;
create policy store_chat_files_staff_read on storage.objects for select to authenticated using (
  bucket_id = 'store-chat-files'
  and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (select public.has_platform_permission('chat.manage'))
);
drop policy if exists store_chat_files_staff_insert on storage.objects;
create policy store_chat_files_staff_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'store-chat-files'
  and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and (select public.has_platform_permission('chat.manage'))
);

-- Platform assets: each permission uploads only into its own folder.
drop policy if exists platform_assets_theme_staff_insert on storage.objects;
create policy platform_assets_theme_staff_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'platform-assets'
  and (storage.foldername(name))[1] = 'theme-studio'
  and (select public.has_platform_permission('content.manage'))
);
drop policy if exists platform_assets_brand_staff_insert on storage.objects;
create policy platform_assets_brand_staff_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'platform-assets'
  and (storage.foldername(name))[1] in ('logo', 'favicon')
  and (select public.has_platform_permission('system.manage'))
);

commit;

-- Rollback:
--   drop policy store_chat_files_staff_read on storage.objects;
--   drop policy store_chat_files_staff_insert on storage.objects;
--   drop policy platform_assets_theme_staff_insert on storage.objects;
--   drop policy platform_assets_brand_staff_insert on storage.objects;
