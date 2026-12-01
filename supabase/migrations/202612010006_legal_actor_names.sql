-- Legal documents, part 3: names of the admins who wrote and published versions, for the admin history.
-- Admins cannot read other people's profiles or auth.users, so this returns the email and display name
-- of the requested users, but only of users who appear as authors or actors in the legal tables: it
-- cannot be used to look up arbitrary accounts.
begin;

create function public.admin_legal_actor_names(requested_users uuid[])
returns table (user_id uuid, email text, display_name text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.legal_admin_guard();
  if requested_users is null or cardinality(requested_users) > 200 then
    raise exception 'legal_invalid_users' using errcode = '22023';
  end if;
  return query
  select u.id, u.email::text, coalesce(nullif(p.display_name, ''), u.raw_user_meta_data ->> 'display_name', '')
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = any (requested_users)
    and (
      exists (select 1 from public.legal_document_versions v where u.id in (v.created_by, v.updated_by, v.published_by))
      or exists (select 1 from public.legal_document_events e where e.actor_id = u.id)
    );
end;
$$;

revoke all on function public.admin_legal_actor_names(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.admin_legal_actor_names(uuid[]) to authenticated;

commit;

-- Rollback: drop function public.admin_legal_actor_names(uuid[]);
