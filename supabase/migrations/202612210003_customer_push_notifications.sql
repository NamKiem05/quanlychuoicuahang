-- Push notifications to customers in the GrowFood app when their order changes (status, payment,
-- cancellation request, refund). The app saves its Expo push token after sign-in; every new row in
-- store_order_events asks the Edge Function order-push (same URL and shared secret in Vault as the
-- store notifications, migration 202612090015) to notify the customer's devices through Expo.
-- Until the Vault secrets exist the trigger does nothing, and it never blocks an order change.

create table if not exists public.customer_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);
create index if not exists customer_push_tokens_user_idx on public.customer_push_tokens (user_id);

-- Only through the functions below.
alter table public.customer_push_tokens enable row level security;
revoke all on public.customer_push_tokens from public, anon, authenticated;

create or replace function public.is_expo_push_token(candidate text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(candidate ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$', false);
$$;

-- Saves this device for the signed-in customer. A device that changes account moves with it.
-- A customer keeps at most 10 devices; the oldest are dropped.
create or replace function public.save_customer_push_token(push_token text, device_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not public.is_expo_push_token(push_token) or device_platform not in ('android', 'ios') then
    raise exception 'invalid push token' using errcode = '22023';
  end if;

  insert into public.customer_push_tokens (user_id, token, platform)
  values (v_user, push_token, device_platform)
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, created_at = now();

  delete from public.customer_push_tokens
  where user_id = v_user
    and id not in (
      select id from public.customer_push_tokens
      where user_id = v_user order by created_at desc limit 10
    );
end;
$$;

-- Signing out: this device stops receiving the customer's notifications.
create or replace function public.delete_customer_push_token(push_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.customer_push_tokens
  where token = push_token and user_id = (select auth.uid());
$$;

revoke all on function public.save_customer_push_token(text, text) from public, anon, authenticated;
revoke all on function public.delete_customer_push_token(text) from public, anon, authenticated;
grant execute on function public.save_customer_push_token(text, text) to authenticated;
grant execute on function public.delete_customer_push_token(text) to authenticated;

-- For the Edge Function (service role only): the customer's devices for one order event, with what
-- the notification needs. Changes the customer made themselves (a cancellation request) are skipped.
create or replace function public.customer_push_targets(target_event bigint)
returns table (
  token_id uuid,
  token text,
  event_type text,
  new_value text,
  order_id uuid,
  public_code text,
  store_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.token, e.event_type, e.new_value, o.id, o.public_code, s.name
  from public.store_order_events e
  join public.orders o on o.id = e.order_id and o.store_id = e.store_id
  join public.stores s on s.id = o.store_id
  join public.customer_push_tokens t on t.user_id = o.customer_user_id
  where e.id = target_event
    and o.customer_user_id is not null
    and (e.actor_id is null or e.actor_id <> o.customer_user_id)
    and public.is_expo_push_token(t.token);
$$;
revoke all on function public.customer_push_targets(bigint) from public, anon, authenticated;
grant execute on function public.customer_push_targets(bigint) to service_role;

-- New order event of an app customer -> ask the Edge Function to notify. pg_net sends after commit.
create or replace function public.notify_customer_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (
    select 1 from public.orders o
    join public.customer_push_tokens t on t.user_id = o.customer_user_id
    where o.id = new.order_id
  ) then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'order_push_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'order_push_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('event_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-order-push-secret', v_secret),
    timeout_milliseconds := 8000
  );
  return null;
exception when others then
  -- A notification problem must never stop an order change.
  return null;
end;
$$;
revoke all on function public.notify_customer_push() from public, anon, authenticated;

drop trigger if exists store_order_events_customer_push on public.store_order_events;
create trigger store_order_events_customer_push
  after insert on public.store_order_events
  for each row execute function public.notify_customer_push();
