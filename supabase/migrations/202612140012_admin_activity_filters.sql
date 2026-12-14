-- Admin activity log, page redesign: the actor's staff role on each row, text search, a role
-- filter, one row by id (detail panel) and the numbers for the summary cards.
-- "Sensitive" mirrors actionTone() in src/lib/admin/activity-labels.ts (the red actions).

-- The actor's role now: 'admin' (full platform admin) or the scoped staff role, null if none.
create or replace function public.admin_activity_role(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.platform_admins pa where pa.user_id = p_user) then 'admin'
    else (select sr.role_code from public.platform_staff_roles sr where sr.user_id = p_user limit 1)
  end;
$$;
revoke all on function public.admin_activity_role(uuid) from public, anon, authenticated;

drop function if exists public.admin_activity(uuid, text, timestamptz, integer, integer);
create or replace function public.admin_activity(
  p_actor uuid default null, p_group text default null, p_since timestamptz default null,
  p_offset integer default 0, p_limit integer default 50,
  p_search text default null, p_role text default null, p_id bigint default null
)
returns table (
  id bigint, occurred_at timestamptz, actor_id uuid, actor_email text, actor_name text, actor_role text, action text,
  target_type text, target_id text, target_label text, store_id uuid, store_name text, detail jsonb,
  ip inet, user_agent text, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  term text := nullif(left(trim(coalesce(p_search, '')), 80), '');
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    with rows as (
      select l.*, coalesce(l.actor_email, lower(u.email)) as a_email, p.display_name as a_name,
        public.admin_activity_role(l.actor_id) as a_role, s.name as s_name
      from public.admin_activity_log l
      left join auth.users u on u.id = l.actor_id
      left join public.profiles p on p.id = l.actor_id
      left join public.stores s on s.id = l.store_id
      where (p_id is null or l.id = p_id)
        and (p_actor is null or l.actor_id = p_actor)
        and (p_group is null or split_part(l.action, '.', 1) = p_group)
        and (p_since is null or l.occurred_at >= p_since)
    ), filtered as (
      select r.* from rows r
      where (p_role is null or coalesce(r.a_role, 'none') = p_role)
        and (term is null or concat_ws(' ', r.a_email, r.a_name, r.target_label, r.target_id, r.s_name, r.action, host(r.ip))
          ilike '%' || replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    )
    select f.id, f.occurred_at, f.actor_id, f.a_email, f.a_name, f.a_role, f.action,
      f.target_type, f.target_id, f.target_label, f.store_id, f.s_name, f.detail, f.ip, f.user_agent, count(*) over ()
    from filtered f
    order by f.occurred_at desc, f.id desc
    offset greatest(coalesce(p_offset, 0), 0)
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
revoke all on function public.admin_activity(uuid, text, timestamptz, integer, integer, text, text, bigint) from public, anon;
grant execute on function public.admin_activity(uuid, text, timestamptz, integer, integer, text, text, bigint) to authenticated;

-- Summary cards for a period (null = all time), with the same period before it for the trend.
create or replace function public.admin_activity_summary(p_since timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sensitive text := '\.(delete|lock|revoke_admin|remove_two_factor|cancel|hide|end_session|invite_revoke|refund)$';
  span interval := case when p_since is null then null else now() - p_since end;
  result jsonb;
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'total', count(*) filter (where p_since is null or l.occurred_at >= p_since),
    'sensitive', count(*) filter (where (p_since is null or l.occurred_at >= p_since) and l.action ~ sensitive),
    'actors', count(distinct l.actor_id) filter (where p_since is null or l.occurred_at >= p_since),
    'today', count(*) filter (where l.occurred_at >= date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh'),
    'previous_total', case when span is null then null else count(*) filter (where l.occurred_at >= p_since - span and l.occurred_at < p_since) end,
    'previous_sensitive', case when span is null then null else count(*) filter (where l.occurred_at >= p_since - span and l.occurred_at < p_since and l.action ~ sensitive) end
  ) into result
  from public.admin_activity_log l
  where p_since is null or l.occurred_at >= p_since - span or l.occurred_at >= date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh';
  return result;
end;
$$;
revoke all on function public.admin_activity_summary(timestamptz) from public, anon;
grant execute on function public.admin_activity_summary(timestamptz) to authenticated;

-- Actors list gains the role for the filter labels.
drop function if exists public.admin_activity_actors();
create or replace function public.admin_activity_actors()
returns table (actor_id uuid, email text, display_name text, role text, actions bigint, last_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    with ids as (
      select pa.user_id as uid from public.platform_admins pa
      union select sr.user_id from public.platform_staff_roles sr
      union select l.actor_id from public.admin_activity_log l where l.actor_id is not null
    )
    select i.uid, lower(u.email), p.display_name, public.admin_activity_role(i.uid),
      (select count(*) from public.admin_activity_log l where l.actor_id = i.uid),
      (select max(l.occurred_at) from public.admin_activity_log l where l.actor_id = i.uid)
    from ids i
    left join auth.users u on u.id = i.uid
    left join public.profiles p on p.id = i.uid
    order by 6 desc nulls last, 2;
end;
$$;
revoke all on function public.admin_activity_actors() from public, anon;
grant execute on function public.admin_activity_actors() to authenticated;
