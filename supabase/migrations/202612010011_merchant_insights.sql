-- Store dashboard insights over the last N days (default 30, 7–90), Vietnam time: average order value,
-- cancellations and their reasons, busy hours (weekday × hour), delivery/pickup and payment mix,
-- confirmation and completion times, new vs returning customers, dishes without sales, and promotion
-- use. Same access rule as get_merchant_overview: SECURITY INVOKER (RLS on orders and events applies)
-- and only for members of the store (has_store_role); anyone else gets null.
begin;

create function public.get_merchant_insights(p_store_id uuid, p_days integer default 30)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
with permitted as (
  select p_store_id as id where public.has_store_role(p_store_id)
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
$$;

revoke all on function public.get_merchant_insights(uuid, integer) from public, anon, service_role;
grant execute on function public.get_merchant_insights(uuid, integer) to authenticated;

commit;

-- Rollback: drop function public.get_merchant_insights(uuid, integer);
