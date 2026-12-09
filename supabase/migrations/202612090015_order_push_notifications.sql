-- Web Push for new orders (PWA phase 2, decided 2026-12-09): a phone or computer that enabled
-- "Nhận thông báo khi khóa màn hình" gets a system notification for every new order of its store,
-- even with the screen locked. Only members who take orders (orders.process) receive it, like the bell
-- (src/lib/order-notices.ts); the member who created the order is skipped.
--
-- Flow: insert on orders -> trigger -> pg_net POST to the Edge Function order-push (URL and shared
-- secret in Vault: order_push_url, order_push_secret) -> order_push_targets() -> Web Push.
-- Until both Vault secrets exist the trigger does nothing, and it never blocks an order.

create extension if not exists pg_net with schema extensions;

-- One row per device (push endpoint) and store it is subscribed for.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth_key text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  unique (endpoint, store_id)
);
create index if not exists push_subscriptions_store_user_idx on public.push_subscriptions (store_id, user_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists push_subscriptions_read_own on public.push_subscriptions;
create policy push_subscriptions_read_own on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.push_subscriptions from anon, authenticated;
grant select (id, store_id, endpoint, created_at, last_success_at) on public.push_subscriptions to authenticated;

-- Only the browsers' own push services, so a stored endpoint cannot make the function call any URL.
create or replace function public.is_web_push_endpoint(candidate text)
returns boolean language sql immutable set search_path = '' as $$
  select candidate ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
    and length(candidate) <= 1000;
$$;

-- Saves this device for the store (a member of the store only); saving again refreshes the keys.
create or replace function public.save_push_subscription(
  target_store uuid,
  sub_endpoint text,
  sub_p256dh text,
  sub_auth text,
  sub_user_agent text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.has_store_role(target_store) then
    raise exception 'not a member of this store' using errcode = '42501';
  end if;
  if not public.is_web_push_endpoint(sub_endpoint)
    or coalesce(length(sub_p256dh), 0) not between 20 and 200
    or coalesce(length(sub_auth), 0) not between 8 and 100 then
    raise exception 'invalid push subscription' using errcode = '22023';
  end if;

  insert into public.push_subscriptions (user_id, store_id, endpoint, p256dh, auth_key, user_agent)
  values ((select auth.uid()), target_store, sub_endpoint, sub_p256dh, sub_auth, left(sub_user_agent, 300))
  on conflict (endpoint, store_id) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_key = excluded.auth_key,
        user_agent = excluded.user_agent, created_at = now();
end;
$$;

-- Turns notifications off for this device and store.
create or replace function public.delete_push_subscription(target_store uuid, sub_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions
  where store_id = target_store and endpoint = sub_endpoint and user_id = (select auth.uid());
$$;

revoke all on function public.save_push_subscription(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.delete_push_subscription(uuid, text) from public, anon, authenticated;
grant execute on function public.save_push_subscription(uuid, text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(uuid, text) to authenticated;

-- For the Edge Function (service role only): the devices to notify about one new order, with what
-- the notification says. Members who take orders, minus the one who created it.
create or replace function public.order_push_targets(target_order uuid, skip_user uuid)
returns table (
  subscription_id uuid,
  endpoint text,
  p256dh text,
  auth_key text,
  store_name text,
  public_code text,
  fulfillment text,
  table_name text,
  total_vnd bigint,
  customer_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select ps.id, ps.endpoint, ps.p256dh, ps.auth_key, s.name, o.public_code, o.fulfillment::text,
    o.table_name_snapshot, o.total_vnd, o.customer_name
  from public.orders as o
  join public.stores as s on s.id = o.store_id and s.status = 'active'
  join public.store_members as m on m.store_id = o.store_id
  join public.push_subscriptions as ps on ps.store_id = o.store_id and ps.user_id = m.user_id
  where o.id = target_order
    and (skip_user is null or m.user_id <> skip_user)
    and not public.is_dedicated_platform_account(m.user_id)
    and 'orders.process' = any (public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
    and public.is_web_push_endpoint(ps.endpoint);
$$;
revoke all on function public.order_push_targets(uuid, uuid) from public, anon, authenticated;
grant execute on function public.order_push_targets(uuid, uuid) to service_role;

-- New order -> ask the Edge Function to notify. pg_net queues the request and sends it after commit.
create or replace function public.notify_order_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'order_push_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'order_push_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('order_id', new.id, 'actor_id', (select auth.uid())),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-order-push-secret', v_secret),
    timeout_milliseconds := 8000
  );
  return null;
exception when others then
  -- A notification problem must never stop an order from being placed.
  return null;
end;
$$;
revoke all on function public.notify_order_push() from public, anon, authenticated;

drop trigger if exists orders_notify_push on public.orders;
create trigger orders_notify_push
  after insert on public.orders
  for each row execute function public.notify_order_push();
