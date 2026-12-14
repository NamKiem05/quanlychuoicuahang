-- Admin activity log: one timeline of what each platform staff account did in /admin
-- (change a store, approve a plan payment, hide a review, edit settings, ...).
-- Rows are written by the server (service role) right after an admin action succeeds; nobody
-- can read or write the table directly. Read through admin_activity(), which needs
-- system.manage (and therefore two-factor). Kept 365 days.
-- The older per-area audits (accounts, stores, staff roles) are copied in once so the timeline
-- starts with the history that already exists; those tables stay as they are.

create table if not exists public.admin_activity_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$' and length(action) <= 60),
  target_type text check (target_type is null or length(target_type) <= 30),
  target_id text check (target_id is null or length(target_id) <= 120),
  target_label text check (target_label is null or length(target_label) <= 200),
  store_id uuid,
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 8000),
  ip inet,
  user_agent text check (user_agent is null or length(user_agent) <= 400)
);
create index if not exists admin_activity_log_time_idx on public.admin_activity_log (occurred_at desc, id desc);
create index if not exists admin_activity_log_actor_idx on public.admin_activity_log (actor_id, occurred_at desc);
create index if not exists admin_activity_log_action_idx on public.admin_activity_log (action, occurred_at desc);
alter table public.admin_activity_log enable row level security;
revoke all on public.admin_activity_log from public, anon, authenticated;

-- One-time copy of the existing audits (skipped if the log already has rows).
do $$
begin
  if exists (select 1 from public.admin_activity_log) then return; end if;
  if to_regclass('public.admin_account_audit') is not null then
    insert into public.admin_activity_log (occurred_at, actor_id, actor_email, action, target_type, target_id, target_label)
    select a.occurred_at, a.actor_id, a.actor_email,
      'account.' || case a.action
        when 'created' then 'create' when 'profile_updated' then 'update' when 'suspended' then 'lock'
        when 'reactivated' then 'unlock' when 'mfa_removed' then 'remove_two_factor'
        when 'email_changed' then 'change_email' else 'other' end,
      'account', a.target_user_id::text, a.target_email
    from public.admin_account_audit a;
  end if;
  if to_regclass('public.admin_store_security_audit') is not null then
    insert into public.admin_activity_log (occurred_at, actor_id, action, target_type, target_id, target_label, store_id, detail)
    select a.occurred_at, a.actor_id,
      'store.' || case when a.action ~ '^[a-z_]+$' then a.action else 'other' end,
      'store', a.store_id::text, a.store_name, a.store_id,
      jsonb_strip_nulls(jsonb_build_object('from', a.old_status, 'to', a.new_status, 'fields', to_jsonb(a.changed_fields)))
    from public.admin_store_security_audit a;
  end if;
  if to_regclass('public.platform_staff_role_audit') is not null then
    insert into public.admin_activity_log (occurred_at, actor_id, action, target_type, target_id, detail)
    select a.occurred_at, a.actor_id, 'staff.role', 'account', a.target_user::text,
      jsonb_strip_nulls(jsonb_build_object('from', a.old_role, 'to', a.new_role))
    from public.platform_staff_role_audit a;
  end if;
end $$;

-- The timeline. p_group is the part of the action before the dot (store, account, plan, ...).
create or replace function public.admin_activity(
  p_actor uuid default null, p_group text default null, p_since timestamptz default null,
  p_offset integer default 0, p_limit integer default 50
)
returns table (
  id bigint, occurred_at timestamptz, actor_id uuid, actor_email text, actor_name text, action text,
  target_type text, target_id text, target_label text, store_id uuid, store_name text, detail jsonb,
  ip inet, user_agent text, total bigint
)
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
    with filtered as (
      select l.* from public.admin_activity_log l
      where (p_actor is null or l.actor_id = p_actor)
        and (p_group is null or split_part(l.action, '.', 1) = p_group)
        and (p_since is null or l.occurred_at >= p_since)
    )
    select f.id, f.occurred_at, f.actor_id, coalesce(f.actor_email, lower(u.email)), p.display_name, f.action,
      f.target_type, f.target_id, f.target_label, f.store_id, s.name, f.detail, f.ip, f.user_agent, count(*) over ()
    from filtered f
    left join auth.users u on u.id = f.actor_id
    left join public.profiles p on p.id = f.actor_id
    left join public.stores s on s.id = f.store_id
    order by f.occurred_at desc, f.id desc
    offset greatest(coalesce(p_offset, 0), 0)
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
revoke all on function public.admin_activity(uuid, text, timestamptz, integer, integer) from public, anon;
grant execute on function public.admin_activity(uuid, text, timestamptz, integer, integer) to authenticated;

-- Staff who appear in the log, for the filter: current platform staff plus anyone already logged.
create or replace function public.admin_activity_actors()
returns table (actor_id uuid, email text, display_name text, actions bigint, last_at timestamptz)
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
    select i.uid, lower(u.email), p.display_name,
      (select count(*) from public.admin_activity_log l where l.actor_id = i.uid),
      (select max(l.occurred_at) from public.admin_activity_log l where l.actor_id = i.uid)
    from ids i
    left join auth.users u on u.id = i.uid
    left join public.profiles p on p.id = i.uid
    order by 5 desc nulls last, 2;
end;
$$;
revoke all on function public.admin_activity_actors() from public, anon;
grant execute on function public.admin_activity_actors() to authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'growdesk-admin-activity-retention') then
    perform cron.unschedule('growdesk-admin-activity-retention');
  end if;
  perform cron.schedule('growdesk-admin-activity-retention', '50 3 * * *',
    $job$delete from public.admin_activity_log where occurred_at < now() - interval '365 days'$job$);
end $$;
