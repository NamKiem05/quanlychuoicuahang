-- Security, phase 1: two-factor sign-in required for platform staff, a sign-in log, and session control.
--
-- 1. Platform staff (full admins and staff with a role) must have finished the two-factor step (jwt
--    aal = aal2) before any admin permission applies. is_platform_admin() and has_platform_permission()
--    gate on it, so every policy and function built on them (194 policies) closes until the code is
--    entered. A staff account without an authenticator app is sent to set one up first
--    (platform_staff_mfa_state() = 'enroll'); setting it up needs no admin permission.
-- 2. security_events: sign-ins (successful and failed), two-factor codes, sign-outs and session
--    revocations, with IP and device. Written by the server only (service role); kept 180 days.
-- 3. Sessions: admins with system.manage list every open session and end one; every signed-in user
--    lists their own sessions and ends the others.

-- ---------------------------------------------------------------- 1. Two-factor for platform staff

-- Staff membership without the two-factor condition: for routing and session limits only, never for access.
create or replace function public.growdesk_is_platform_staff(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target is not null and (
    exists (select 1 from public.platform_admins a where a.user_id = target)
    or exists (select 1 from public.platform_staff_roles r where r.user_id = target)
  );
$$;
revoke all on function public.growdesk_is_platform_staff(uuid) from public, anon, authenticated;

create or replace function public.growdesk_staff_aal_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;
revoke all on function public.growdesk_staff_aal_ok() from public, anon;
grant execute on function public.growdesk_staff_aal_ok() to authenticated;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.growdesk_staff_aal_ok() and exists (
    select 1
    from public.platform_admins
    where user_id = (select auth.uid())
  );
$$;

create or replace function public.has_platform_permission(permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_admin() or (public.growdesk_staff_aal_ok() and exists (
    select 1 from public.platform_staff_roles r
    where r.user_id = (select auth.uid()) and permission = any (public.platform_role_permissions(r.role_code))
  ));
$$;

create or replace function public.my_platform_permissions()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.is_platform_admin() then array['*']
    when not public.growdesk_staff_aal_ok() then array[]::text[]
    else coalesce((select public.platform_role_permissions(r.role_code) from public.platform_staff_roles r where r.user_id = (select auth.uid())), array[]::text[])
  end;
$$;

-- Staff before the code still land on /admin (which then asks for the code or the app setup).
create or replace function public.platform_account_access()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.is_platform_admin() then 'admin'
    when exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then 'admin'
    when public.is_dedicated_platform_account(auth.uid()) then 'admin_inactive'
    else 'merchant'
  end;
$$;

-- What a staff account still has to do: 'none' (not staff), 'ok', 'verify' (enter the code) or 'enroll'.
create or replace function public.platform_staff_mfa_state()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not public.growdesk_is_platform_staff(auth.uid()) then 'none'
    when public.growdesk_staff_aal_ok() then 'ok'
    when exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then 'verify'
    else 'enroll'
  end;
$$;
revoke all on function public.platform_staff_mfa_state() from public, anon;
grant execute on function public.platform_staff_mfa_state() to authenticated;

-- Same as 202612140004 except that the staff limits use growdesk_is_platform_staff(): staff keep the
-- 60-minute idle limit and 12-hour cap even before the two-factor step.
create or replace function public.growdesk_session_status(record_activity boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_key text := auth.jwt()->>'session_id';
  actor uuid := auth.uid();
  started_at timestamptz;
  auth_deadline timestamptz;
  last_active timestamptz;
  checked_at timestamptz;
  deadline timestamptz;
  idle_limit interval;
  max_age interval;
begin
  if actor is null or session_key is null or session_key !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    return jsonb_build_object('status', 'expired');
  end if;

  if record_activity then
    -- Serialize activity from different tabs and do not resurrect a revoked session.
    perform 1 from auth.sessions s where s.id = session_key::uuid and s.user_id = actor for no key update;
    if not found then return jsonb_build_object('status', 'expired'); end if;
  end if;

  select s.created_at, s.not_after, coalesce(a.last_activity_at, s.created_at)
  into started_at, auth_deadline, last_active
  from auth.sessions s
  join auth.users u on u.id = s.user_id
  left join public.growdesk_session_activity a on a.session_id = s.id
  where s.id = session_key::uuid and s.user_id = actor
    and (u.banned_until is null or u.banned_until <= clock_timestamp());
  if not found then return jsonb_build_object('status', 'expired'); end if;

  checked_at := clock_timestamp();
  if auth_deadline <= checked_at then return jsonb_build_object('status', 'expired'); end if;

  -- Signed in with the password only, but the account has an authenticator app: ask for its code first.
  if public.growdesk_mfa_pending() then return jsonb_build_object('status', 'mfa_required'); end if;

  if public.growdesk_is_platform_staff(actor) or public.is_dedicated_platform_account(actor) then
    -- Platform staff see every store: short idle limit and a 12-hour cap.
    idle_limit := interval '60 minutes';
    max_age := interval '12 hours';
  elsif exists (select 1 from public.store_members m where m.user_id = actor and m.role in ('owner', 'staff')) then
    -- Store accounts run kitchen and counter screens that sit untouched for hours:
    -- stay signed in until 30 days without activity, no fixed cap.
    idle_limit := interval '30 days';
    max_age := null;
  else
    return jsonb_build_object('status', 'active');
  end if;

  deadline := least(last_active + idle_limit, started_at + max_age, auth_deadline);
  if deadline <= checked_at then return jsonb_build_object('status', 'expired'); end if;

  if record_activity then
    insert into public.growdesk_session_activity (session_id, last_activity_at)
    values (session_key::uuid, checked_at)
    on conflict (session_id) do update set last_activity_at = excluded.last_activity_at;
    deadline := least(checked_at + idle_limit, started_at + max_age, auth_deadline);
  end if;
  return jsonb_build_object('status', 'active', 'remainingMs', floor(extract(epoch from (deadline - checked_at)) * 1000));
end;
$$;

-- ---------------------------------------------------------------- 2. Security event log

create table public.security_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  event text not null check (event in (
    'login_success', 'login_failed', 'mfa_success', 'mfa_failed', 'logout',
    'session_revoked', 'other_sessions_revoked'
  )),
  method text check (method is null or length(method) <= 40),
  user_id uuid,
  email text check (email is null or length(email) <= 254),
  ip inet,
  user_agent text check (user_agent is null or length(user_agent) <= 400),
  reason text check (reason is null or length(reason) <= 80),
  actor_id uuid,
  session_id uuid
);
create index security_events_time_idx on public.security_events (occurred_at desc);
create index security_events_user_idx on public.security_events (user_id, occurred_at desc);
create index security_events_ip_idx on public.security_events (ip, occurred_at desc);
create index security_events_failed_idx on public.security_events (event, occurred_at desc) where event in ('login_failed', 'mfa_failed');
alter table public.security_events enable row level security;
revoke all on public.security_events from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'growdesk-security-events-retention') then
    perform cron.unschedule('growdesk-security-events-retention');
  end if;
  perform cron.schedule('growdesk-security-events-retention', '41 3 * * *',
    $job$delete from public.security_events where occurred_at < now() - interval '180 days'$job$);
end;
$$;

-- ---------------------------------------------------------------- 3. Sessions

-- Every open session, newest activity first (admins with system.manage).
create or replace function public.admin_list_sessions(max_rows integer default 200)
returns table (
  session_id uuid, user_id uuid, email text, display_name text, is_staff boolean,
  created_at timestamptz, last_active_at timestamptz, ip inet, user_agent text, aal text, is_current boolean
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
    select s.id, s.user_id, u.email::text, p.display_name, public.growdesk_is_platform_staff(s.user_id),
      s.created_at,
      greatest(s.created_at, s.updated_at, s.refreshed_at::timestamptz, a.last_activity_at),
      s.ip, s.user_agent, s.aal::text,
      s.id::text = auth.jwt() ->> 'session_id'
    from auth.sessions s
    join auth.users u on u.id = s.user_id
    left join public.profiles p on p.id = s.user_id
    left join public.growdesk_session_activity a on a.session_id = s.id
    where s.not_after is null or s.not_after > now()
    order by 7 desc
    limit least(greatest(coalesce(max_rows, 200), 1), 1000);
end;
$$;
revoke all on function public.admin_list_sessions(integer) from public, anon;
grant execute on function public.admin_list_sessions(integer) to authenticated;

-- Ends one session (not the caller's own: that is the sign-out button). Logged.
create or replace function public.admin_end_session(target_session uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if target_session::text = auth.jwt() ->> 'session_id' then
    raise exception 'use sign out for the current session' using errcode = '22023';
  end if;
  delete from auth.sessions where id = target_session returning user_id into owner;
  if owner is null then return false; end if;
  insert into public.security_events (event, user_id, actor_id, session_id, reason)
  values ('session_revoked', owner, auth.uid(), target_session, 'admin');
  return true;
end;
$$;
revoke all on function public.admin_end_session(uuid) from public, anon;
grant execute on function public.admin_end_session(uuid) to authenticated;

-- The caller's own open sessions.
create or replace function public.my_sessions()
returns table (session_id uuid, created_at timestamptz, last_active_at timestamptz, ip inet, user_agent text, is_current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.created_at,
    greatest(s.created_at, s.updated_at, s.refreshed_at::timestamptz, a.last_activity_at),
    s.ip, s.user_agent, s.id::text = auth.jwt() ->> 'session_id'
  from auth.sessions s
  left join public.growdesk_session_activity a on a.session_id = s.id
  where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
  order by 3 desc
  limit 100;
$$;
revoke all on function public.my_sessions() from public, anon;
grant execute on function public.my_sessions() to authenticated;

-- Ends one of the caller's other sessions, or all of them (target_session null). Logged.
create or replace function public.end_my_other_sessions(target_session uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_session text := auth.jwt() ->> 'session_id';
  ended integer;
begin
  if auth.uid() is null or current_session is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- Before the two-factor code the session cannot end the account's other (verified) sessions.
  if public.growdesk_mfa_pending() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  delete from auth.sessions
  where user_id = auth.uid() and id::text <> current_session
    and (target_session is null or id = target_session);
  get diagnostics ended = row_count;
  if ended > 0 then
    insert into public.security_events (event, user_id, actor_id, session_id, reason)
    values (case when target_session is null then 'other_sessions_revoked' else 'session_revoked' end,
      auth.uid(), auth.uid(), target_session, 'self:' || ended);
  end if;
  return ended;
end;
$$;
revoke all on function public.end_my_other_sessions(uuid) from public, anon;
grant execute on function public.end_my_other_sessions(uuid) to authenticated;

-- Two-factor state of platform staff for the roles page (full admins only).
create or replace function public.admin_staff_two_factor()
returns table (user_id uuid, has_factor boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    select x.user_id, exists (select 1 from auth.mfa_factors f where f.user_id = x.user_id and f.status = 'verified')
    from (select a.user_id from public.platform_admins a union select r.user_id from public.platform_staff_roles r) x;
end;
$$;
revoke all on function public.admin_staff_two_factor() from public, anon;
grant execute on function public.admin_staff_two_factor() to authenticated;
