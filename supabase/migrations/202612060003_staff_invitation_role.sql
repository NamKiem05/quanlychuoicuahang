-- The invited person sees the role of each invitation (staff roles, 202612060001/0002) before accepting.
-- my_store_staff_invitations() (202611180027) gains a staff_role column; the return type changes,
-- so the function is dropped and created again with the same checks and grants.
-- Rerunning: safe.
begin;

drop function if exists public.my_store_staff_invitations();
create function public.my_store_staff_invitations()
returns table(id uuid, store_name text, store_slug text, created_at timestamptz, expires_at timestamptz, staff_role text)
language sql stable security definer set search_path = '' as $$
  select i.id, s.name, s.slug, i.created_at, i.expires_at, i.staff_role
  from public.store_staff_invitations i join public.stores s on s.id = i.store_id join auth.users u on u.id = auth.uid()
  where u.email_confirmed_at is not null and lower(u.email) = lower(i.email) and i.status = 'pending' and i.expires_at > now()
    and not public.is_dedicated_platform_account(u.id)
  order by i.created_at desc, i.id;
$$;

revoke all on function public.my_store_staff_invitations() from public, anon, authenticated;
grant execute on function public.my_store_staff_invitations() to authenticated;

notify pgrst, 'reload schema';

commit;
