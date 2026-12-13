-- Chat files live under "<store id>/<uuid>" in the private store-chat-files bucket.
-- The policies from 202611300003 wrote `storage.foldername(name)` inside a subquery on
-- public.stores, so `name` resolved to stores.name instead of the file path. Effects:
--   * store members could not upload or open their own chat files;
--   * an owner who renamed their store to "<own store id>/x" could read every store's chat
--     files and upload into any store's folder.
-- Qualify the column so the check uses the file path again. No data changes.
begin;

drop policy if exists store_chat_files_read on storage.objects;
drop policy if exists store_chat_files_insert on storage.objects;

create policy store_chat_files_read on storage.objects for select to authenticated
using (
  bucket_id = 'store-chat-files'
  and exists (
    select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1]
      and (public.is_platform_admin() or public.has_store_role(s.id))
  )
);

create policy store_chat_files_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'store-chat-files'
  and exists (
    select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1]
      and (public.is_platform_admin() or public.has_store_role(s.id))
  )
);

commit;
