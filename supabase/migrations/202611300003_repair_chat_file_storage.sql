-- Repair chat attachments on projects that drifted from 202611180010_live_chat_management.sql.
-- Symptom: uploading to store-chat-files fails with "new row violates row-level security policy".
-- Safe to run more than once: every step either creates what is missing or replaces it with the
-- same definition as 202611180010 (no data is changed or removed).
begin;

-- Private bucket for chat files (5 MB; images, PDF, plain text).
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('store-chat-files', 'store-chat-files', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf','text/plain'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Files live under "<store id>/<uuid>"; only that store's members and platform admins may use them.
drop policy if exists store_chat_files_read on storage.objects;
drop policy if exists store_chat_files_insert on storage.objects;
drop policy if exists store_chat_files_delete_own on storage.objects;
create policy store_chat_files_read on storage.objects for select to authenticated using (bucket_id = 'store-chat-files' and exists(select 1 from public.stores s where s.id::text = (storage.foldername(name))[1] and (public.is_platform_admin() or public.has_store_role(s.id))));
create policy store_chat_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'store-chat-files' and exists(select 1 from public.stores s where s.id::text = (storage.foldername(name))[1] and (public.is_platform_admin() or public.has_store_role(s.id))));
create policy store_chat_files_delete_own on storage.objects for delete to authenticated using (bucket_id = 'store-chat-files' and owner_id = auth.uid()::text and not exists(select 1 from public.store_admin_messages m where m.attachment_path = name));

-- Message columns pointing at the file.
alter table public.store_admin_messages add column if not exists attachment_path text unique, add column if not exists attachment_name text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chat_attachment_pair_check' and conrelid = 'public.store_admin_messages'::regclass) then
    alter table public.store_admin_messages add constraint chat_attachment_pair_check
      check ((attachment_path is null and attachment_name is null) or (attachment_path is not null and char_length(attachment_name) between 1 and 150));
  end if;
end $$;

-- Records the chat message for an uploaded file (same body as 202611180010).
create or replace function public.send_store_chat_attachment(target_store uuid, path text, filename text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.store_admin_messages%rowtype; actor uuid := auth.uid(); role_name text;
begin
  if actor is null or not (public.is_platform_admin() or public.has_store_role(target_store)) then raise exception 'not authorized' using errcode = '42501'; end if;
  if char_length(trim(coalesce(filename,''))) not between 1 and 150 or path !~ ('^' || target_store::text || '/[a-f0-9-]{36}$') or not exists (select 1 from storage.objects o where o.bucket_id = 'store-chat-files' and o.name = path and o.owner_id = actor::text) then raise exception 'invalid attachment' using errcode = '22023'; end if;
  role_name := case when public.is_platform_admin() then 'admin' else 'merchant' end;
  insert into public.store_admin_messages(store_id, sender_id, sender_role, body, attachment_path, attachment_name)
  values(target_store, actor, role_name, 'Tệp đính kèm: ' || trim(filename), path, trim(filename)) returning * into m;
  return to_jsonb(m);
end; $$;
revoke all on function public.send_store_chat_attachment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.send_store_chat_attachment(uuid,text,text) to authenticated;

commit;
