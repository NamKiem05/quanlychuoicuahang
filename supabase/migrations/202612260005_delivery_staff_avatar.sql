-- The carrier dialog shows each member's picture: store_delivery_staff also returns the uploaded avatar
-- (profiles.avatar_path) and the Google/Facebook picture from the sign-in metadata. The app shows the
-- uploaded one first, as the header does (accountAvatarUrl). Who may call it is unchanged (202612260002):
-- members with orders.deliver or orders.process, live session, own store only. Never the e-mail.
-- Rerunning: safe (drop if exists + create).
begin;

drop function if exists public.store_delivery_staff(uuid);
create function public.store_delivery_staff(p_store_id uuid)
returns table (user_id uuid, display_name text, staff_role text, avatar_path text, social_picture text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, public.store_member_display_name(m.user_id),
    case when m.role = 'owner' then 'owner' else m.staff_role end,
    p.avatar_path,
    coalesce(u.raw_user_meta_data ->> 'picture', u.raw_user_meta_data ->> 'avatar_url')
  from public.store_members m
  left join public.profiles p on p.id = m.user_id
  left join auth.users u on u.id = m.user_id
  where m.store_id = p_store_id
    and 'orders.deliver' = any (public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
    and (public.has_store_permission(p_store_id, 'orders.deliver') or public.has_store_permission(p_store_id, 'orders.process'))
    and public.growdesk_session_is_active()
  order by m.role, m.created_at, m.user_id;
$$;
revoke all on function public.store_delivery_staff(uuid) from public, anon, authenticated;
grant execute on function public.store_delivery_staff(uuid) to authenticated;

commit;

-- Rollback: rerun the store_delivery_staff block of 202612260002 after
-- drop function public.store_delivery_staff(uuid);
