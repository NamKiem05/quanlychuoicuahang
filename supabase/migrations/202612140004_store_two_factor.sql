-- Two-step sign-in for store accounts (2026-12-14).
-- Owners and staff may turn on an authenticator app (TOTP, e.g. Google Authenticator) in their account.
-- Supabase then issues an aal1 session after the password and an aal2 session after the 6-digit code.
-- An account with a verified factor that has not entered the code yet ("MFA pending") gets no store data:
--   * has_store_role / has_store_permission (used by the store RLS policies and most store functions)
--     answer false;
--   * growdesk_session_status answers 'mfa_required', so growdesk_session_is_active() is false and the
--     proxy sends the browser to /login/xac-minh;
--   * the functions that read store_members themselves refuse or return nothing;
--   * the user cannot change their own profile.
-- Accounts without a verified factor work exactly as before.

create or replace function public.growdesk_mfa_pending()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2'
    and exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    );
$$;

revoke all on function public.growdesk_mfa_pending() from public;
grant execute on function public.growdesk_mfa_pending() to anon, authenticated;

CREATE OR REPLACE FUNCTION public.has_store_role(requested_store_id uuid, allowed_roles store_member_role[] DEFAULT ARRAY['owner'::store_member_role, 'staff'::store_member_role])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select not public.is_dedicated_platform_account(auth.uid()) and not public.growdesk_mfa_pending() and exists (
    select 1 from public.store_members
    where store_id = requested_store_id and user_id = (select auth.uid()) and role = any (allowed_roles)
  );
$function$;

CREATE OR REPLACE FUNCTION public.has_store_permission(target_store uuid, permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.store_members m
    where m.store_id = target_store and m.user_id = (select auth.uid())
      and not public.is_dedicated_platform_account((select auth.uid()))
      and permission = any (public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
  ) and not public.growdesk_mfa_pending();
$function$;

-- Same as 202612140001 plus the 'mfa_required' answer.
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

  -- Signed in with the password only, but the account has an authenticator app: ask for its code first.
  if public.growdesk_mfa_pending() then return jsonb_build_object('status', 'mfa_required'); end if;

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

-- Functions that check store membership without the helpers above (bodies as on prod 2026-12-14).
-- create_store_with_merchant_plan(text,text,text,text,text,uuid,smallint,integer)
CREATE OR REPLACE FUNCTION public.create_store_with_merchant_plan(store_name text, store_slug text, store_phone text, store_address text, store_location text, category_id uuid, store_province smallint DEFAULT NULL::smallint, store_ward integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare buyer uuid := auth.uid(); new_store uuid;
begin
  if public.growdesk_mfa_pending() then raise exception 'mfa_required' using errcode = '42501'; end if;
  if buyer is null then raise exception 'sign_in_required'; end if;
  if category_id is null or not exists (select 1 from public.business_categories where id = category_id) then raise exception 'invalid_business_category'; end if;
  if store_slug is null or char_length(store_slug) > 80 then raise exception 'invalid_store_slug'; end if;
  if store_slug in ('admin', 'api', 'auth', 'chat', 'dashboard', 'demo', 'login', 'merchant-plan', 'store-host', 'track-order', 'www') then raise exception 'reserved_store_slug'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 142));
  if exists (select 1 from public.store_members where user_id = buyer) then raise exception 'existing_store'; end if;
  insert into public.stores (created_by, billing_owner_id, name, slug, phone, address, location, status, accepts_orders, business_category_id, province_code, ward_code)
    values (buyer, buyer, store_name, store_slug, store_phone, store_address, store_location::extensions.geography, 'active', false, category_id, store_province, store_ward)
    returning id into new_store;
  insert into public.store_members (store_id, user_id, role) values (new_store, buyer, 'owner');
end; $function$;

-- my_order_scope_stores(text)
CREATE OR REPLACE FUNCTION public.my_order_scope_stores(p_scope text)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(m.store_id), '{}'::uuid[])
  from public.store_members m
  cross join lateral (
    select public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end) as perms
  ) p
  where m.user_id = (select auth.uid())
    and not public.is_dedicated_platform_account((select auth.uid()))
    and not public.growdesk_mfa_pending()
    and case p_scope
      when 'member' then true
      when 'full' then p.perms && array['orders.process', 'payments.collect']
      when 'kitchen' then 'orders.kitchen' = any (p.perms)
      when 'deliver' then 'orders.deliver' = any (p.perms)
      else false
    end;
$function$;

-- my_store_access(uuid)
CREATE OR REPLACE FUNCTION public.my_store_access(target_store uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select jsonb_build_object(
      'role', m.role,
      'staff_role', m.staff_role,
      'permissions', to_jsonb(public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
    )
    from public.store_members m
    where m.store_id = target_store and m.user_id = (select auth.uid())
      and not public.is_dedicated_platform_account((select auth.uid()))
    and not public.growdesk_mfa_pending()
  ), jsonb_build_object('role', null, 'staff_role', null, 'permissions', '[]'::jsonb));
$function$;

-- request_merchant_plan(text)
CREATE OR REPLACE FUNCTION public.request_merchant_plan(requested_plan text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  buyer uuid := auth.uid();
  wanted public.service_plans%rowtype;
  current_code text;
  current_monthly numeric;
  current_is_trial boolean;
  expiry timestamptz;
  wanted_monthly numeric;
  upgrade_price integer;
begin
  if public.growdesk_mfa_pending() then raise exception 'mfa_required' using errcode = '42501'; end if;
  select * into wanted from public.service_plans where code = requested_plan and status = 'active';
  if buyer is null or not found then raise exception 'invalid_plan'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 142));
  if exists (select 1 from public.store_members m join public.stores s on s.id = m.store_id
    where m.user_id = buyer and s.billing_owner_id is distinct from buyer) then
    raise exception 'existing_store';
  end if;
  perform public.expire_merchant_plan_upgrades(buyer);
  if exists (select 1 from public.merchant_plan_payments where user_id = buyer and status = 'pending') then return; end if;

  if wanted.trial_days > 0 and public.merchant_trial_available(buyer) then
    insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months, status, paid_at, valid_from, valid_until, is_trial)
      values (buyer, wanted.code, 0, 1, 'approved', now(), now(), now() + make_interval(days => wanted.trial_days), true);
    return;
  end if;

  current_code := public.merchant_current_plan(buyer);
  wanted_monthly := wanted.price_vnd::numeric / wanted.billing_months;
  if current_code is not null and current_code <> wanted.code then
    select p.amount_vnd::numeric / p.period_months, p.valid_until, p.is_trial into current_monthly, expiry, current_is_trial
    from public.merchant_plan_payments p
    where p.user_id = buyer and p.status = 'approved' and p.plan = current_code and p.valid_from <= now() and p.valid_until > now()
    order by p.valid_until desc limit 1;
    if not current_is_trial and wanted_monthly > current_monthly then
      upgrade_price := greatest(1, ceil((wanted_monthly - current_monthly) * extract(epoch from (expiry - now()))
        / extract(epoch from (expiry - (expiry - interval '1 month')))))::integer;
      insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months, upgrade_amount_vnd, upgrade_expires_at)
        values (buyer, wanted.code, wanted.price_vnd, wanted.billing_months, upgrade_price, expiry);
      return;
    end if;
  end if;
  insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months)
    values (buyer, wanted.code, wanted.price_vnd, wanted.billing_months);
end;
$function$;

-- respond_store_staff_invitation(uuid,boolean)
CREATE OR REPLACE FUNCTION public.respond_store_staff_invitation(invite_id uuid, accept_invitation boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare invitation public.store_staff_invitations%rowtype; user_email text; target_store uuid;
begin
  if public.growdesk_mfa_pending() then raise exception 'mfa_required' using errcode = '42501'; end if;
  if auth.uid() is null or accept_invitation is null or public.is_dedicated_platform_account(auth.uid()) then raise exception 'not authorized' using errcode = '42501'; end if;
  select lower(email) into user_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  select store_id into target_store from public.store_staff_invitations where id = invite_id;
  if target_store is null then raise exception 'invitation unavailable' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_store::text, 173));
  select * into invitation from public.store_staff_invitations where id = invite_id for update;
  if not found or user_email is null or user_email <> lower(invitation.email) or invitation.status <> 'pending' or invitation.expires_at <= now() then raise exception 'invitation unavailable' using errcode = '22023'; end if;
  if accept_invitation then
    insert into public.store_members(store_id, user_id, role, staff_role) values(invitation.store_id, auth.uid(), 'staff', invitation.staff_role) on conflict (store_id, user_id) do nothing;
  end if;
  update public.store_staff_invitations set status = case when accept_invitation then 'accepted' else 'declined' end, responded_at = now() where id = invite_id;
end;
$function$;

drop policy if exists profiles_update_mfa on public.profiles;
create policy profiles_update_mfa on public.profiles
  as restrictive for update to authenticated
  using (not (select public.growdesk_mfa_pending()))
  with check (not (select public.growdesk_mfa_pending()));

-- Admin removes an authenticator for an owner who lost the phone (after checking who is calling).
alter table public.admin_account_audit drop constraint if exists admin_account_audit_action_check;
alter table public.admin_account_audit add constraint admin_account_audit_action_check
  check (action = any (array['created', 'profile_updated', 'suspended', 'reactivated', 'mfa_removed']));

-- PostgREST pre-request guard: a session waiting for its code is not expired. It must still reach the
-- auth helpers and growdesk_session_status (to be sent to /login/xac-minh instead of being signed out);
-- store data stays closed to it through the helpers and growdesk_session_is_active() above.
CREATE OR REPLACE FUNCTION public.growdesk_postgrest_session_guard()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user <> 'authenticated' then
    return;
  end if;
  if coalesce(public.growdesk_session_status(false) ->> 'status', '') not in ('active', 'mfa_required') then
    raise exception 'GrowDesk session expired' using errcode = 'PT401';
  end if;
end;
$function$;
