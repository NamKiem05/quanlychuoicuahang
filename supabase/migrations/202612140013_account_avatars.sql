-- Account avatars: every account (store owner, store staff, GrowDesk staff) uploads its own picture.
-- Files live in the public bucket "avatars" under "<user id>/<random uuid>.<ext>"; each user writes only
-- inside their own folder. profiles.avatar_path is set only through set_my_avatar, which checks the
-- path belongs to the caller and the file exists, so nobody can point their profile at another file.

alter table public.profiles add column if not exists avatar_path text;
alter table public.profiles drop constraint if exists profiles_avatar_path_own_folder;
alter table public.profiles add constraint profiles_avatar_path_own_folder check (
  avatar_path is null
  or avatar_path ~ ('^' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$')
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_own_select on storage.objects;
drop policy if exists avatars_own_insert on storage.objects;
drop policy if exists avatars_own_delete on storage.objects;
create policy avatars_own_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Sets (or clears, with null) the caller's avatar. Returns the previous path so the caller can delete it.
create or replace function public.set_my_avatar(p_path text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_old text;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_path is not null then
    if p_path !~ ('^' || v_uid::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$') then
      raise exception 'invalid avatar path' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'avatars' and o.name = p_path) then
      raise exception 'avatar file not found' using errcode = '22023';
    end if;
  end if;
  select p.avatar_path into v_old from public.profiles p where p.id = v_uid for update;
  if not found then
    insert into public.profiles (id, avatar_path) values (v_uid, p_path);
  else
    update public.profiles set avatar_path = p_path, updated_at = now() where id = v_uid;
  end if;
  return v_old;
end;
$$;
revoke all on function public.set_my_avatar(text) from public, anon, authenticated;
grant execute on function public.set_my_avatar(text) to authenticated;

-- Staff list for the store owner now carries each member's avatar.
drop function if exists public.owner_store_staff_list(uuid);
create function public.owner_store_staff_list(target_store uuid)
returns table(user_id uuid, role public.store_member_role, joined_at timestamptz, email text, display_name text, avatar_path text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_store_role(target_store, array['owner']::public.store_member_role[]) then raise exception 'not authorized' using errcode = '42501'; end if;
  return query select m.user_id, m.role, m.created_at, u.email::text, coalesce(nullif(p.display_name,''), u.raw_user_meta_data->>'display_name', ''), p.avatar_path
    from public.store_members m join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id
    where m.store_id = target_store order by m.created_at, m.user_id;
end;
$$;
revoke all on function public.owner_store_staff_list(uuid) from public, anon, authenticated;
grant execute on function public.owner_store_staff_list(uuid) to authenticated;
