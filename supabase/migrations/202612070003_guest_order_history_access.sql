-- A guest's order history on a food store's website, proven by an emailed code.
--
-- The guest gives the phone and email used when ordering. The server emails a 6-digit code (valid 10 minutes,
-- 5 tries) to that address, and only when the store has an order with exactly that phone and email. The
-- answer to the guest is the same either way, so nobody can probe who ordered where. A correct code opens
-- a 30-day session (a random token kept by the browser) that lists every order of that phone + email at
-- that store, and nothing at any other store.
--
-- Only hashes are stored: of the code and of the session token. Tables and functions are reachable by
-- service_role only (the /api/store-orders routes); anon and authenticated get nothing.
begin;

create table if not exists public.guest_order_access_codes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  phone_digits text not null check (phone_digits ~ '^[0-9]{9,16}$'),
  email_lower text not null check (length(email_lower) between 3 and 254),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  -- false when the store has no order with this phone + email: kept only so it counts towards the rate limit.
  deliverable boolean not null,
  attempts smallint not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists guest_order_access_codes_lookup_idx
  on public.guest_order_access_codes (store_id, phone_digits, email_lower, created_at desc);
create index if not exists guest_order_access_codes_phone_idx on public.guest_order_access_codes (phone_digits, created_at desc);
create index if not exists guest_order_access_codes_email_idx on public.guest_order_access_codes (email_lower, created_at desc);

create table if not exists public.guest_order_access_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  store_id uuid not null references public.stores(id) on delete cascade,
  phone_digits text not null,
  email_lower text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.guest_order_access_codes enable row level security;
alter table public.guest_order_access_sessions enable row level security;
revoke all on public.guest_order_access_codes, public.guest_order_access_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.guest_order_access_codes, public.guest_order_access_sessions to service_role;

-- Records a code request. Returns 'send' (email the code), 'skip' (no matching order: send nothing) or
-- 'rate_limited' (3 requests per 15 minutes for one phone, or for one email, across all stores).
create or replace function public.guest_order_history_request(
  requested_store_id uuid, requested_phone text, requested_email text, requested_code_hash text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := regexp_replace(coalesce(requested_phone, ''), '[^0-9]', '', 'g');
  v_email text := lower(trim(coalesce(requested_email, '')));
  v_deliverable boolean;
begin
  if v_phone !~ '^[0-9]{9,16}$' or length(v_email) not between 3 and 254 or requested_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid request' using errcode = '22023';
  end if;
  -- Serialise requests for the same phone so two parallel calls cannot both pass the limit.
  perform pg_advisory_xact_lock(hashtextextended('guest-order-history:' || v_phone, 0));

  delete from public.guest_order_access_codes where created_at < now() - interval '1 day';
  delete from public.guest_order_access_sessions where expires_at < now();

  if (select count(*) from public.guest_order_access_codes
        where phone_digits = v_phone and created_at > now() - interval '15 minutes') >= 3
     or (select count(*) from public.guest_order_access_codes
        where email_lower = v_email and created_at > now() - interval '15 minutes') >= 3 then
    return 'rate_limited';
  end if;

  select exists (
    select 1 from public.orders o
    join public.stores s on s.id = o.store_id
    where o.store_id = requested_store_id and s.status = 'active'
      and not exists (select 1 from public.business_categories c where c.id = s.business_category_id and c.merchandise_mode = 'retail')
      and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = v_phone
      and lower(trim(o.customer_email)) = v_email
  ) into v_deliverable;

  -- A new code replaces any earlier one for the same guest at this store.
  update public.guest_order_access_codes set consumed_at = now()
    where store_id = requested_store_id and phone_digits = v_phone and email_lower = v_email and consumed_at is null;
  insert into public.guest_order_access_codes (store_id, phone_digits, email_lower, code_hash, deliverable, expires_at)
    values (requested_store_id, v_phone, v_email, requested_code_hash, v_deliverable, now() + interval '10 minutes');
  return case when v_deliverable then 'send' else 'skip' end;
end;
$$;

-- Checks a code. On success opens a 30-day session under requested_token_hash and returns 'ok';
-- otherwise 'invalid' (wrong code, 5th failure burns the code) or 'expired' (no live code to check).
create or replace function public.guest_order_history_verify(
  requested_store_id uuid, requested_phone text, requested_email text, requested_code_hash text, requested_token_hash text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := regexp_replace(coalesce(requested_phone, ''), '[^0-9]', '', 'g');
  v_email text := lower(trim(coalesce(requested_email, '')));
  v_code public.guest_order_access_codes;
begin
  if requested_token_hash !~ '^[0-9a-f]{64}$' or requested_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid request' using errcode = '22023';
  end if;
  select * into v_code from public.guest_order_access_codes
    where store_id = requested_store_id and phone_digits = v_phone and email_lower = v_email
      and consumed_at is null and expires_at > now() and attempts < 5
    order by created_at desc limit 1
    for update;
  if not found then return 'expired'; end if;

  if not v_code.deliverable or v_code.code_hash <> requested_code_hash then
    update public.guest_order_access_codes set attempts = attempts + 1,
      consumed_at = case when attempts + 1 >= 5 then now() else null end
      where id = v_code.id;
    return 'invalid';
  end if;

  update public.guest_order_access_codes set consumed_at = now() where id = v_code.id;
  insert into public.guest_order_access_sessions (token_hash, store_id, phone_digits, email_lower, expires_at)
    values (requested_token_hash, requested_store_id, v_phone, v_email, now() + interval '30 days');
  return 'ok';
end;
$$;

-- The session's orders at its store, newest first (at most 50), each in the shape of track_guest_order,
-- with the phone the guest ordered with (needed for the cancel request on that order). Null when the
-- session is unknown, expired or belongs to another store.
create or replace function public.guest_order_history_list(requested_store_id uuid, requested_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_session public.guest_order_access_sessions;
begin
  select * into v_session from public.guest_order_access_sessions
    where token_hash = requested_token_hash and store_id = requested_store_id and expires_at > now();
  if not found then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('phone', o.customer_phone, 'order', public.track_guest_order(o.public_code, o.customer_phone))
      order by o.created_at desc)
    from (
      select o.public_code, o.customer_phone, o.created_at from public.orders o
      where o.store_id = v_session.store_id
        and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = v_session.phone_digits
        and lower(trim(o.customer_email)) = v_session.email_lower
        and o.public_code is not null
      order by o.created_at desc limit 50
    ) o
  ), '[]'::jsonb);
end;
$$;

-- Ends a session ("Thoát" on the orders page).
create or replace function public.guest_order_history_end(requested_token_hash text)
returns void language sql security definer set search_path = '' as $$
  delete from public.guest_order_access_sessions where token_hash = requested_token_hash;
$$;

revoke all on function public.guest_order_history_request(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.guest_order_history_verify(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.guest_order_history_list(uuid, text) from public, anon, authenticated;
revoke all on function public.guest_order_history_end(text) from public, anon, authenticated;
grant execute on function public.guest_order_history_request(uuid, text, text, text) to service_role;
grant execute on function public.guest_order_history_verify(uuid, text, text, text, text) to service_role;
grant execute on function public.guest_order_history_list(uuid, text) to service_role;
grant execute on function public.guest_order_history_end(text) to service_role;

commit;
