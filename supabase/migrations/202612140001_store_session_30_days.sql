-- Store owners and staff stay signed in until 30 days without activity (no 12-hour cap).
-- Platform admins and support keep 60 minutes idle / 12 hours. least() ignores the null max_age.
create or replace function public.growdesk_session_status(record_activity boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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

  if public.platform_account_access() in ('admin', 'admin_inactive') or public.has_support_ticket_permission() then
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
