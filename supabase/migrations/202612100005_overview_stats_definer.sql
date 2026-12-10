-- Faster dashboard overview (2026-12-10).
-- get_merchant_overview and get_merchant_insights ran as the caller, so every orders / order_items /
-- store_order_events / products row went through row-level security: several OR'ed policies per row
-- (has_store_role per row, platform permission checks) and the live-session policy on orders, once
-- per scan. With 15 orders on prod they still took about 110 and 150 ms per call.
-- Both now run as security definer. Access is unchanged: the "permitted" step admits only a member of
-- the store (has_store_role, as the row policies did) with a live session (growdesk_session_is_active,
-- as the orders policy did), and every table read is joined to that one store. Bodies are otherwise
-- identical to the live versions (202611180017, 202612010011).

CREATE OR REPLACE FUNCTION public.get_merchant_overview(p_store_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with bounds as (
  select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today
), permitted as (
  select p_store_id as id where public.has_store_role(p_store_id) and public.growdesk_session_is_active()
), store_orders as (
  select o.*, regexp_replace(o.customer_phone, '[^0-9]', '', 'g') as phone_key
  from public.orders o join permitted p on p.id = o.store_id
), customers as (
  select phone_key, min(created_at) as first_order, count(*) as order_count,
    max(customer_name) as customer_name
  from store_orders where phone_key <> '' group by phone_key
), product_totals as (
  select i.product_id, case when i.product_id is null then i.product_name_snapshot end as deleted_name,
    max(i.product_name_snapshot) as product_name, sum(i.quantity)::bigint as quantity,
    sum(i.quantity::bigint * i.unit_price_snapshot_vnd)::bigint as revenue
  from public.order_items i join store_orders o on o.id = i.order_id and o.store_id = i.store_id
  where o.payment_status = 'paid' and o.status not in ('cancelled', 'rejected')
  group by i.product_id, case when i.product_id is null then i.product_name_snapshot end
), daily_orders as (
  select d.day::date as day, count(o.id)::bigint as total
  from bounds b cross join lateral generate_series(b.today - 6, b.today, interval '1 day') d(day)
  left join store_orders o on (o.created_at at time zone 'Asia/Ho_Chi_Minh')::date = d.day::date
  group by d.day
)
select jsonb_build_object(
  'revenue_today', coalesce((select sum(o.total_vnd) from store_orders o, bounds b where o.payment_status = 'paid' and o.status not in ('cancelled','rejected') and (o.payment_confirmed_at at time zone 'Asia/Ho_Chi_Minh')::date = b.today), 0),
  'revenue_month', coalesce((select sum(o.total_vnd) from store_orders o, bounds b where o.payment_status = 'paid' and o.status not in ('cancelled','rejected') and o.payment_confirmed_at >= (date_trunc('month', b.today)::timestamp at time zone 'Asia/Ho_Chi_Minh') and o.payment_confirmed_at < ((b.today + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh')), 0),
  'revenue_year', coalesce((select sum(o.total_vnd) from store_orders o, bounds b where o.payment_status = 'paid' and o.status not in ('cancelled','rejected') and o.payment_confirmed_at >= (date_trunc('year', b.today)::timestamp at time zone 'Asia/Ho_Chi_Minh') and o.payment_confirmed_at < ((b.today + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh')), 0),
  'total_orders', (select count(*) from store_orders),
  'new_orders', (select count(*) from store_orders where status = 'pending'),
  'processing_orders', (select count(*) from store_orders where status in ('confirmed','preparing','ready','out_for_delivery')),
  'completed_orders', (select count(*) from store_orders where status = 'completed'),
  'cancelled_orders', (select count(*) from store_orders where status in ('cancelled','rejected')),
  'total_customers', (select count(*) from customers),
  'new_customers_month', (select count(*) from customers c, bounds b where c.first_order >= (date_trunc('month', b.today)::timestamp at time zone 'Asia/Ho_Chi_Minh') and c.first_order < ((b.today + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh')),
  'low_stock', (select count(*) from public.products p join permitted a on a.id = p.store_id where p.status = 'active' and p.stock_quantity <= p.low_stock_threshold),
  'daily_orders', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'total', total) order by day) from daily_orders), '[]'::jsonb),
  'top_revenue_products', coalesce((select jsonb_agg(to_jsonb(t)) from (select product_name, quantity, revenue from product_totals order by revenue desc, product_name limit 5) t), '[]'::jsonb),
  'top_customers', coalesce((select jsonb_agg(to_jsonb(t)) from (select customer_name, order_count from customers order by order_count desc, customer_name, phone_key limit 5) t), '[]'::jsonb)
) from permitted;
$function$;

CREATE OR REPLACE FUNCTION public.get_merchant_insights(p_store_id uuid, p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with permitted as (
  select p_store_id as id where public.has_store_role(p_store_id) and public.growdesk_session_is_active()
), span as (
  select least(90, greatest(7, coalesce(p_days, 30))) as days,
    (((now() at time zone 'Asia/Ho_Chi_Minh')::date - (least(90, greatest(7, coalesce(p_days, 30))) - 1))::timestamp
      at time zone 'Asia/Ho_Chi_Minh') as starts
), orders_in as (
  select o.*, regexp_replace(o.customer_phone, '[^0-9]', '', 'g') as phone_key,
    o.created_at at time zone 'Asia/Ho_Chi_Minh' as local_at
  from public.orders o
  join permitted p on p.id = o.store_id
  cross join span s
  where o.created_at >= s.starts
), sold as (
  select * from orders_in where status not in ('cancelled', 'rejected')
), paid as (
  select * from sold where payment_status = 'paid'
), first_orders as (
  -- A customer is "new" when their first order ever with this store falls inside the span.
  select regexp_replace(o.customer_phone, '[^0-9]', '', 'g') as phone_key, min(o.created_at) as first_at
  from public.orders o join permitted p on p.id = o.store_id
  group by 1
), confirmations as (
  select extract(epoch from (min(e.created_at) - o.created_at)) / 60 as minutes
  from orders_in o
  join public.store_order_events e on e.order_id = o.id and e.store_id = o.store_id
  where e.event_type = 'status' and e.new_value = 'confirmed'
  group by o.id, o.created_at
), completions as (
  -- orders has no completion time: the first status event to completed is used (202611180019).
  select extract(epoch from (min(e.created_at) - o.created_at)) / 60 as minutes
  from sold o
  join public.store_order_events e on e.order_id = o.id and e.store_id = o.store_id
  where o.status = 'completed' and e.event_type = 'status' and e.new_value = 'completed'
  group by o.id, o.created_at
), customers as (
  select distinct o.phone_key, f.first_at >= s.starts as is_new
  from sold o join first_orders f on f.phone_key = o.phone_key cross join span s
  where o.phone_key <> ''
), sold_products as (
  select distinct i.product_id from public.order_items i join sold o on o.id = i.order_id and o.store_id = i.store_id
  where i.product_id is not null
)
select case when not exists (select 1 from permitted) then null else jsonb_build_object(
  'days', (select days from span),
  'orders', (select count(*) from orders_in),
  'sold_orders', (select count(*) from sold),
  'paid_orders', (select count(*) from paid),
  'paid_revenue_vnd', (select coalesce(sum(total_vnd), 0) from paid),
  'average_order_vnd', (select coalesce(round(avg(total_vnd)), 0) from paid),
  'cancelled_orders', (select count(*) from orders_in where status in ('cancelled', 'rejected')),
  'cancellation_reasons', coalesce((
    select jsonb_agg(jsonb_build_object('reason', r.reason, 'orders', r.orders) order by r.orders desc, r.reason)
    from (
      -- The store's reason (cancel or void, 202611300002) first, then the guest's request reason (202611150008).
      select coalesce(nullif(btrim(store_cancel_reason), ''), nullif(btrim(cancellation_request_reason), ''), 'Không ghi lý do') as reason, count(*) as orders
      from orders_in where status in ('cancelled', 'rejected')
      group by 1 order by 2 desc, 1 limit 5
    ) r), '[]'::jsonb),
  'busy_hours', coalesce((
    select jsonb_agg(jsonb_build_object('weekday', x.weekday, 'hour', x.hour, 'orders', x.orders))
    from (
      select extract(isodow from local_at)::int as weekday, extract(hour from local_at)::int as hour, count(*) as orders
      from orders_in group by 1, 2
    ) x), '[]'::jsonb),
  'fulfillment', coalesce((select jsonb_object_agg(x.kind, x.orders) from (select fulfillment::text as kind, count(*) as orders from sold group by 1) x), '{}'::jsonb),
  'payment', coalesce((select jsonb_object_agg(x.kind, x.orders) from (select payment_method::text as kind, count(*) as orders from sold group by 1) x), '{}'::jsonb),
  'confirm_minutes_median', (select round(percentile_cont(0.5) within group (order by minutes)::numeric, 1) from confirmations),
  'complete_minutes_median', (select round(percentile_cont(0.5) within group (order by minutes)::numeric, 1) from completions where minutes >= 0),
  'customers', (select count(*) from customers),
  'new_customers', (select count(*) from customers where is_new),
  'returning_customers', (select count(*) from customers where not is_new),
  'slow_products', coalesce((
    select jsonb_agg(x.name order by x.name)
    from (
      select p.name from public.products p join permitted a on a.id = p.store_id cross join span s
      where p.status = 'active' and p.created_at < s.starts and p.id not in (select product_id from sold_products)
      order by p.name limit 8
    ) x), '[]'::jsonb),
  'promotion_orders', (select count(*) from sold where promotion_code is not null),
  'promotion_discount_vnd', (select coalesce(sum(discount_vnd), 0) from sold where promotion_code is not null),
  'promotion_revenue_vnd', (select coalesce(sum(total_vnd), 0) from paid where promotion_code is not null)
) end;
$function$;

revoke all on function public.get_merchant_overview(uuid) from public, anon;
revoke all on function public.get_merchant_insights(uuid, integer) from public, anon;
grant execute on function public.get_merchant_overview(uuid) to authenticated;
grant execute on function public.get_merchant_insights(uuid, integer) to authenticated;

-- Orders of a store by time (insights span, daily chart); the status-first index cannot range on time.
create index if not exists orders_store_created_idx on public.orders (store_id, created_at desc);
