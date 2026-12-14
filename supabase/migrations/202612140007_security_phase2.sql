-- Security phase 2: attack detection, temporary sign-in lockout, security alert centre.
--
-- 1. Lockout. Sign-in happens in the browser against Supabase Auth, so the lock is checked by the
--    sign-in page before it calls Supabase (password and email-code sign-in, two-factor code). It is
--    computed from public.security_events, so it needs no state of its own:
--      - an address (IP) with 10 failed sign-ins in 15 minutes waits 15 minutes;
--      - an email with 5 failed sign-ins in 15 minutes (since its last success) waits 15 minutes;
--      - an account with 5 wrong two-factor codes in 15 minutes waits 15 minutes.
--    A script calling the Supabase Auth API directly does not pass through this check; Supabase's own
--    per-IP rate limits apply there.
-- 2. Alerts. public.security_alerts is filled by triggers (failed sign-in bursts, wrong two-factor
--    codes, a platform staff sign-in from a new address, a store's bank account changed, platform
--    admin or staff roles changed). Repeats of the same alert within an hour are folded into one row.
--    New alerts are emailed to the platform admins by /api/monitoring/collect (pg_cron, every minute).
-- 3. Detection. admin_security_detection() summarises the last 24 hours or 7 days for the
--    "Phát hiện tấn công" page. Every admin function needs system.manage (and therefore two-factor).

-- ---------------------------------------------------------------- 1. Event types and lockout

alter table public.security_events drop constraint if exists security_events_event_check;
alter table public.security_events add constraint security_events_event_check check (event in (
  'login_success', 'login_failed', 'mfa_success', 'mfa_failed', 'logout',
  'session_revoked', 'other_sessions_revoked', 'login_blocked', 'mfa_blocked'
));
create index if not exists security_events_email_idx on public.security_events (email, occurred_at desc)
  where email is not null;

-- When the given address / email may try to sign in again (null = not locked).
create or replace function public.security_login_lock(p_ip inet, p_email text)
returns table (scope text, locked_until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with ip_fail as (
    select count(*) n, max(e.occurred_at) last_at from public.security_events e
    where p_ip is not null and e.ip = p_ip and e.event = 'login_failed' and e.occurred_at > now() - interval '15 minutes'
  ), last_ok as (
    select max(e.occurred_at) at from public.security_events e
    where p_email is not null and e.email = lower(trim(p_email)) and e.event = 'login_success'
  ), email_fail as (
    select count(*) n, max(e.occurred_at) last_at from public.security_events e, last_ok
    where p_email is not null and e.email = lower(trim(p_email)) and e.event = 'login_failed'
      and e.occurred_at > greatest(now() - interval '15 minutes', coalesce(last_ok.at, '-infinity'))
  )
  select 'ip', ip_fail.last_at + interval '15 minutes' from ip_fail where ip_fail.n >= 10
  union all
  select 'email', email_fail.last_at + interval '15 minutes' from email_fail where email_fail.n >= 5
  order by 2 desc
  limit 1;
$$;
revoke all on function public.security_login_lock(inet, text) from public, anon, authenticated;

create or replace function public.security_mfa_lock(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  with last_ok as (
    select max(e.occurred_at) at from public.security_events e
    where e.user_id = p_user and e.event = 'mfa_success'
  ), fails as (
    select count(*) n, max(e.occurred_at) last_at from public.security_events e, last_ok
    where e.user_id = p_user and e.event = 'mfa_failed'
      and e.occurred_at > greatest(now() - interval '15 minutes', coalesce(last_ok.at, '-infinity'))
  )
  select case when n >= 5 then last_at + interval '15 minutes' end from fails;
$$;
revoke all on function public.security_mfa_lock(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. Alerts

create table if not exists public.security_alerts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  occurrences integer not null default 1,
  kind text not null check (kind in (
    'login_burst_ip', 'login_burst_email', 'mfa_burst', 'staff_new_ip', 'bank_account_changed', 'admin_role_changed'
  )),
  severity text not null check (severity in ('medium', 'high', 'critical')),
  title text not null check (length(title) <= 200),
  detail jsonb not null default '{}'::jsonb,
  dedupe_key text not null unique check (length(dedupe_key) <= 300),
  status text not null default 'new' check (status in ('new', 'seen', 'resolved')),
  handled_by uuid,
  handled_at timestamptz,
  note text check (note is null or length(note) <= 500),
  notify_state text not null default 'pending' check (notify_state in ('pending', 'sent', 'failed')),
  notify_attempts integer not null default 0,
  notify_claimed_until timestamptz,
  notify_error text check (notify_error is null or length(notify_error) <= 300)
);
create index if not exists security_alerts_status_idx on public.security_alerts (status, last_seen_at desc);
create index if not exists security_alerts_notify_idx on public.security_alerts (created_at) where notify_state = 'pending';
alter table public.security_alerts enable row level security;
revoke all on public.security_alerts from public, anon, authenticated;

-- Opens an alert, or folds a repeat into the open one with the same key.
create or replace function public.security_raise_alert(p_kind text, p_severity text, p_title text, p_detail jsonb, p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.security_alerts (kind, severity, title, detail, dedupe_key)
  values (p_kind, p_severity, left(p_title, 200), coalesce(p_detail, '{}'::jsonb), left(p_key, 300))
  on conflict (dedupe_key) do update
    set occurrences = public.security_alerts.occurrences + 1,
        last_seen_at = now(),
        detail = excluded.detail;
$$;
revoke all on function public.security_raise_alert(text, text, text, jsonb, text) from public, anon, authenticated;

-- Sign-in log → alerts.
create or replace function public.security_events_alerts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  hour_key text := to_char(date_trunc('hour', now()), 'YYYYMMDDHH24');
  is_staff boolean;
  known boolean;
begin
  if new.event = 'login_failed' then
    if new.ip is not null then
      select count(*) into n from public.security_events
      where ip = new.ip and event = 'login_failed' and occurred_at > now() - interval '15 minutes';
      if n >= 10 then
        perform public.security_raise_alert('login_burst_ip', 'high',
          'Nhiều lần đăng nhập sai từ một địa chỉ IP',
          jsonb_build_object('ip', host(new.ip), 'failures_15m', n, 'last_email', new.email),
          'login_burst_ip:' || host(new.ip) || ':' || hour_key);
      end if;
    end if;
    if new.email is not null then
      select count(*) into n from public.security_events
      where email = new.email and event = 'login_failed' and occurred_at > now() - interval '15 minutes';
      if n >= 5 then
        select exists (select 1 from auth.users u where lower(u.email) = new.email) into known;
        if known then
          select public.growdesk_is_platform_staff((select u.id from auth.users u where lower(u.email) = new.email limit 1)) into is_staff;
          perform public.security_raise_alert('login_burst_email', case when is_staff then 'critical' else 'medium' end,
            case when is_staff then 'Nhiều lần đăng nhập sai vào tài khoản quản trị' else 'Nhiều lần đăng nhập sai vào một tài khoản' end,
            jsonb_build_object('email', new.email, 'failures_15m', n, 'last_ip', host(new.ip), 'is_staff', is_staff),
            'login_burst_email:' || new.email || ':' || hour_key);
        end if;
      end if;
    end if;
  elsif new.event = 'mfa_failed' and new.user_id is not null then
    select count(*) into n from public.security_events
    where user_id = new.user_id and event = 'mfa_failed' and occurred_at > now() - interval '15 minutes';
    if n >= 5 then
      -- Wrong two-factor codes after a correct password: someone may know the password.
      perform public.security_raise_alert('mfa_burst', 'high',
        'Nhiều lần nhập sai mã xác thực hai lớp',
        jsonb_build_object('email', new.email, 'user_id', new.user_id, 'failures_15m', n, 'last_ip', host(new.ip)),
        'mfa_burst:' || new.user_id || ':' || hour_key);
    end if;
  elsif new.event in ('login_success', 'mfa_success') and new.user_id is not null and new.ip is not null
    and public.growdesk_is_platform_staff(new.user_id) then
    -- Platform staff signing in from an address not seen for them in 90 days (only once a history exists).
    if exists (select 1 from public.security_events e where e.user_id = new.user_id and e.id <> new.id
                 and e.event in ('login_success', 'mfa_success') and e.ip is not null)
       and not exists (select 1 from public.security_events e where e.user_id = new.user_id and e.id <> new.id
                 and e.event in ('login_success', 'mfa_success') and e.ip = new.ip and e.occurred_at > now() - interval '90 days') then
      perform public.security_raise_alert('staff_new_ip', 'medium',
        'Tài khoản quản trị đăng nhập từ địa chỉ IP mới',
        jsonb_build_object('email', new.email, 'user_id', new.user_id, 'ip', host(new.ip), 'user_agent', left(new.user_agent, 200)),
        'staff_new_ip:' || new.user_id || ':' || host(new.ip));
    end if;
  end if;
  return null;
exception when others then
  return null; -- An alert must never block the sign-in log.
end;
$$;
revoke all on function public.security_events_alerts() from public, anon, authenticated;
drop trigger if exists security_events_alerts on public.security_events;
create trigger security_events_alerts after insert on public.security_events
  for each row execute function public.security_events_alerts();

-- A store's bank account for transfers changed.
create or replace function public.security_bank_account_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_store uuid := coalesce(new.store_id, old.store_id);
  store_name text;
  actor_email text;
  mask text;
begin
  if tg_op = 'UPDATE' and new.bank_code is not distinct from old.bank_code
     and new.account_number is not distinct from old.account_number
     and new.account_name is not distinct from old.account_name then
    return null;
  end if;
  select s.name into store_name from public.stores s where s.id = row_store;
  select lower(u.email) into actor_email from auth.users u where u.id = auth.uid();
  perform public.security_raise_alert('bank_account_changed', 'high',
    'Tài khoản ngân hàng nhận tiền của cửa hàng đã thay đổi',
    jsonb_build_object(
      'store_id', row_store, 'store_name', store_name, 'operation', lower(tg_op),
      'by_email', actor_email, 'by_user', auth.uid(),
      'old_bank', case when tg_op <> 'INSERT' then old.bank_code end,
      'old_account', case when tg_op <> 'INSERT' and old.account_number is not null then '••••' || right(old.account_number, 4) end,
      'new_bank', case when tg_op <> 'DELETE' then new.bank_code end,
      'new_account', case when tg_op <> 'DELETE' and new.account_number is not null then '••••' || right(new.account_number, 4) end,
      'new_name', case when tg_op <> 'DELETE' then new.account_name end),
    'bank_account_changed:' || row_store || ':' || gen_random_uuid());
  return null;
exception when others then
  return null; -- Never block the store's own change.
end;
$$;
revoke all on function public.security_bank_account_alert() from public, anon, authenticated;
drop trigger if exists security_bank_account_alert on public.store_payment_methods;
create trigger security_bank_account_alert after insert or update or delete on public.store_payment_methods
  for each row execute function public.security_bank_account_alert();

-- Platform admin or staff roles changed.
create or replace function public.security_role_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := coalesce(new.user_id, old.user_id);
  target_email text;
  actor_email text;
  role_text text;
  old_role text;
begin
  select lower(u.email) into target_email from auth.users u where u.id = target;
  select lower(u.email) into actor_email from auth.users u where u.id = auth.uid();
  if tg_table_name = 'platform_staff_roles' then
    role_text := case when tg_op = 'DELETE' then old.role_code else new.role_code end;
    if tg_op = 'UPDATE' then old_role := old.role_code; end if;
  else
    role_text := 'admin';
  end if;
  perform public.security_raise_alert('admin_role_changed',
    case when tg_table_name = 'platform_admins' then 'critical' else 'high' end,
    case when tg_table_name = 'platform_admins' then 'Quyền quản trị viên nền tảng đã thay đổi' else 'Vai trò nhân viên nền tảng đã thay đổi' end,
    jsonb_build_object('table', tg_table_name, 'operation', lower(tg_op), 'user_id', target, 'email', target_email,
      'role', role_text, 'old_role', old_role,
      'by_email', actor_email, 'by_user', auth.uid()),
    'admin_role_changed:' || target || ':' || gen_random_uuid());
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function public.security_role_alert() from public, anon, authenticated;
drop trigger if exists security_role_alert on public.platform_admins;
create trigger security_role_alert after insert or delete on public.platform_admins
  for each row execute function public.security_role_alert();
drop trigger if exists security_role_alert on public.platform_staff_roles;
create trigger security_role_alert after insert or update or delete on public.platform_staff_roles
  for each row execute function public.security_role_alert();

-- Admin pages.
create or replace function public.admin_security_alerts(p_status text default null, max_rows integer default 200)
returns setof public.security_alerts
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
    select * from public.security_alerts a
    where p_status is null or a.status = p_status or (p_status = 'open' and a.status <> 'resolved')
    order by (a.status = 'new') desc, a.last_seen_at desc
    limit least(greatest(coalesce(max_rows, 200), 1), 500);
end;
$$;
revoke all on function public.admin_security_alerts(text, integer) from public, anon;
grant execute on function public.admin_security_alerts(text, integer) to authenticated;

create or replace function public.admin_security_alert_counts()
returns table (new_count integer, open_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('system.manage') then
    return query select 0, 0;
    return;
  end if;
  return query
    select count(*) filter (where a.status = 'new')::integer, count(*) filter (where a.status <> 'resolved')::integer
    from public.security_alerts a;
end;
$$;
revoke all on function public.admin_security_alert_counts() from public, anon;
grant execute on function public.admin_security_alert_counts() to authenticated;

create or replace function public.admin_security_alert_update(p_id bigint, p_status text, p_note text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_status not in ('new', 'seen', 'resolved') then
    raise exception 'invalid status' using errcode = '22023';
  end if;
  update public.security_alerts
  set status = p_status, handled_by = auth.uid(), handled_at = now(),
      note = coalesce(nullif(left(trim(p_note), 500), ''), note)
  where id = p_id;
  return found;
end;
$$;
revoke all on function public.admin_security_alert_update(bigint, text, text) from public, anon;
grant execute on function public.admin_security_alert_update(bigint, text, text) to authenticated;

-- Email delivery (service role only, called by /api/monitoring/collect).
create or replace function public.security_claim_alert_notifications()
returns setof public.security_alerts
language sql
security definer
set search_path = ''
as $$
  update public.security_alerts a
  set notify_claimed_until = now() + interval '2 minutes', notify_attempts = a.notify_attempts + 1
  where a.id in (
    select id from public.security_alerts
    where notify_state = 'pending' and notify_attempts < 5
      and (notify_claimed_until is null or notify_claimed_until < now())
    order by created_at
    limit 20
    for update skip locked
  )
  returning a.*;
$$;
revoke all on function public.security_claim_alert_notifications() from public, anon, authenticated;

create or replace function public.security_finish_alert_notification(p_id bigint, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.security_alerts
  set notify_state = case when p_error is null then 'sent' when notify_attempts >= 5 then 'failed' else 'pending' end,
      notify_error = left(p_error, 300), notify_claimed_until = null
  where id = p_id;
$$;
revoke all on function public.security_finish_alert_notification(bigint, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. Detection summary

create or replace function public.admin_security_detection(p_hours integer default 24)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  since timestamptz := now() - make_interval(hours => case when p_hours = 168 then 168 else 24 end);
  result jsonb;
begin
  if not public.has_platform_permission('system.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
      'failed_logins', count(*) filter (where event = 'login_failed'),
      'failed_ips', count(distinct ip) filter (where event = 'login_failed'),
      'mfa_failures', count(*) filter (where event = 'mfa_failed'),
      'blocked', count(*) filter (where event in ('login_blocked', 'mfa_blocked')),
      'successes', count(*) filter (where event in ('login_success'))
    ) from public.security_events where occurred_at > since),
    'locked_ips', (select count(*) from (
      select ip from public.security_events
      where event = 'login_failed' and ip is not null and occurred_at > now() - interval '15 minutes'
      group by ip having count(*) >= 10) x),
    'top_ips', coalesce((select jsonb_agg(row_to_json(t) order by t.failures desc) from (
      select host(e.ip) ip, count(*) failures, count(distinct e.email) emails, max(e.occurred_at) last_at,
        (select l.locked_until from public.security_login_lock(e.ip, null) l) locked_until,
        count(*) filter (where e.event in ('login_blocked', 'mfa_blocked')) blocked
      from public.security_events e
      where e.occurred_at > since and e.ip is not null and e.event in ('login_failed', 'mfa_failed', 'login_blocked', 'mfa_blocked')
      group by e.ip order by count(*) desc limit 15) t), '[]'::jsonb),
    'top_emails', coalesce((select jsonb_agg(row_to_json(t) order by t.failures desc) from (
      select e.email, count(*) failures, count(distinct e.ip) ips, max(e.occurred_at) last_at,
        exists (select 1 from auth.users u where lower(u.email) = e.email) account_exists,
        (select l.locked_until from public.security_login_lock(null, e.email) l) locked_until
      from public.security_events e
      where e.occurred_at > since and e.email is not null and e.event = 'login_failed'
      group by e.email order by count(*) desc limit 15) t), '[]'::jsonb),
    'mfa_accounts', coalesce((select jsonb_agg(row_to_json(t) order by t.failures desc) from (
      select max(e.email) email, e.user_id, count(*) failures, max(e.occurred_at) last_at,
        public.security_mfa_lock(e.user_id) locked_until
      from public.security_events e
      where e.occurred_at > since and e.user_id is not null and e.event = 'mfa_failed'
      group by e.user_id order by count(*) desc limit 10) t), '[]'::jsonb),
    -- Hit tables keep one day only, and hold hashed addresses.
    'promo_guessing', coalesce((select jsonb_agg(row_to_json(t) order by t.attempts desc) from (
      select s.name store_name, left(h.ip_hash, 10) ip_hash, count(*) attempts, max(h.created_at) last_at
      from public.promotion_attempt_hits h join public.stores s on s.id = h.store_id
      where h.created_at > greatest(since, now() - interval '1 day')
      group by s.name, h.ip_hash having count(*) >= 5 order by count(*) desc limit 10) t), '[]'::jsonb),
    'order_bursts', coalesce((select jsonb_agg(row_to_json(t) order by t.orders desc) from (
      select s.name store_name, left(h.ip_hash, 10) ip_hash, count(*) orders, max(h.created_at) last_at
      from public.guest_order_ip_hits h join public.stores s on s.id = h.store_id
      where h.created_at > greatest(since, now() - interval '1 day')
      group by s.name, h.ip_hash having count(*) >= 8 order by count(*) desc limit 10) t), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_security_detection(integer) from public, anon;
grant execute on function public.admin_security_detection(integer) to authenticated;

-- Resolved alerts are kept 180 days, like the sign-in log.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'growdesk-security-alerts-retention') then
    perform cron.unschedule('growdesk-security-alerts-retention');
  end if;
  perform cron.schedule('growdesk-security-alerts-retention', '43 3 * * *',
    $job$delete from public.security_alerts where status = 'resolved' and last_seen_at < now() - interval '180 days'$job$);
end;
$$;
