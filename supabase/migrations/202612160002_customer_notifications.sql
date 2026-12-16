-- Customer notifications for GrowDesk Mobile (2026-12-16): the bell on the home screen lists what
-- happened to the signed-in customer's orders: placed, each status change, payment, cancellation
-- request and refund. store_order_events (202611180019) already records every change, but its RLS
-- lets only store members read it; this function returns the rows of the caller's own orders only
-- (orders.customer_user_id = auth.uid(), linked by 202612150001), never the actor or old values.
-- Placing an order is not an event there, so each order adds one 'placed' row at created_at.
-- Last 60 days, newest first, at most 100 rows. Read-only; no table changes. Rerunning: safe.
begin;

create or replace function public.customer_notifications(requested_limit integer default 50)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select o.id, o.store_id, o.public_code, o.created_at, s.name as store_name, s.slug as store_slug,
      s.logo_url as store_logo
    from public.orders o
    join public.stores s on s.id = o.store_id
    where auth.uid() is not null
      and o.customer_user_id = auth.uid()
      and o.created_at > now() - interval '60 days'
  ),
  feed as (
    select 'e' || e.id::text as id, e.event_type as kind, e.new_value as value, e.created_at,
      m.id as order_id, m.public_code, m.store_name, m.store_slug, m.store_logo
    from public.store_order_events e
    join mine m on m.id = e.order_id and m.store_id = e.store_id
    union all
    select 'o' || m.id::text, 'placed', null, m.created_at,
      m.id, m.public_code, m.store_name, m.store_slug, m.store_logo
    from mine m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'kind', f.kind, 'value', f.value, 'created_at', f.created_at,
    'order_id', f.order_id, 'public_code', f.public_code,
    'store_name', f.store_name, 'store_slug', f.store_slug, 'store_logo', f.store_logo
  ) order by f.created_at desc, f.id desc), '[]'::jsonb)
  from (
    select * from feed
    order by created_at desc, id desc
    limit greatest(1, least(coalesce(requested_limit, 50), 100))
  ) f;
$$;

revoke all on function public.customer_notifications(integer) from public, anon, authenticated;
grant execute on function public.customer_notifications(integer) to authenticated;

commit;
