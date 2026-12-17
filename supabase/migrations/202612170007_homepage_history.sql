-- History of the customer app home page for admins with content.manage (web
-- /admin/content/mobile-home/versions): the published versions with who published them, and the
-- recent homepage changes from admin_activity_log (the full log stays system.manage only).
begin;

create function public.admin_homepage_versions(p_limit integer default 50)
returns table (
  id uuid, version_no integer, status text, note text, section_count integer, item_count integer,
  restored_from_no integer, published_at timestamptz, published_by_name text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_platform_permission('content.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    select v.id, v.version_no, v.status, v.note, v.section_count, v.item_count, r.version_no,
           v.published_at,
           case when v.published_by is null then null
                else coalesce(nullif(btrim(p.display_name), ''), lower(u.email)) end
    from public.homepage_versions v
    left join public.homepage_versions r on r.id = v.restored_from
    left join auth.users u on u.id = v.published_by
    left join public.profiles p on p.id = v.published_by
    order by v.version_no desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

create function public.admin_homepage_activity(p_limit integer default 30)
returns table (occurred_at timestamptz, actor_name text, action text, target_label text, detail jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_platform_permission('content.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    select l.occurred_at,
           coalesce(nullif(btrim(p.display_name), ''), l.actor_email, lower(u.email)),
           l.action, l.target_label, l.detail
    from public.admin_activity_log l
    left join auth.users u on u.id = l.actor_id
    left join public.profiles p on p.id = l.actor_id
    where l.action like 'content.mobile\_home\_%'
    order by l.occurred_at desc, l.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 100);
end;
$$;

revoke all on function public.admin_homepage_versions(integer), public.admin_homepage_activity(integer) from public, anon;
grant execute on function public.admin_homepage_versions(integer), public.admin_homepage_activity(integer) to authenticated;

commit;

-- Down (manual):
-- drop function public.admin_homepage_activity(integer), public.admin_homepage_versions(integer);
