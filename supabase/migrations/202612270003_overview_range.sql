-- One period for the whole store dashboard (/dashboard, 2026-12-27).
--
-- The overview page had a different span per section: today / month / year cards, an all-time order
-- count, top dishes and customers, 7-day order bars and cash split, 30-day insights. The page now has a
-- single period filter (as on Tài chính: today, yesterday, 7 / 30 days, this / last month, this year or
-- from-to, at most 366 days), and these functions take that period as two Vietnam calendar days.
--
-- They are range versions of get_merchant_overview / get_merchant_insights (202612100005) and
-- get_merchant_payment_split (202612250002), with the same access: a member of the store
-- (has_store_role) with a live session (growdesk_session_is_active), every table read joined to that
-- one store, the work done in the database. The old functions stay for pages already open.
--
-- Rules carried over: an order belongs to the day it was placed (created_at), money to the day it was
-- confirmed paid (payment_confirmed_at); cancelled and rejected orders bring no money; a customer is a
-- phone number, "new" when their first order ever with the store is inside the period.

begin;

-- The period as timestamps; refuses an empty, reversed or too long range.
create function public.merchant_overview_bounds(p_from date, p_to date)
returns table (starts timestamptz, ends timestamptz, days integer, prev_starts timestamptz)
language plpgsql stable set search_path = '' as $$
declare
  span integer;
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  span := p_to - p_from + 1;
  if span > 366 then
    raise exception 'period longer than 366 days' using errcode = '22023';
  end if;
  return query select
    (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh'),
    ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh'),
    span,
    ((p_from - span)::timestamp at time zone 'Asia/Ho_Chi_Minh');
end;
$$;

revoke all on function public.merchant_overview_bounds(date, date) from public, anon;
grant execute on function public.merchant_overview_bounds(date, date) to authenticated;

-- Cards, order bars, order states, top dishes and top customers of a period; the cards also for the
-- same number of days just before it (prev_*), for the "so với kỳ trước" change.
create function public.get_merchant_overview_range(p_store_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = '' as $$
with span as (
  select * from public.merchant_overview_bounds(p_from, p_to)
), permitted as (
  select p_store_id as id where public.has_store_role(p_store_id) and public.growdesk_session_is_active()
), placed as (
  -- Orders placed in the period or the one before it.
  select o.id, o.status, o.total_vnd, o.customer_name, o.created_at,
    regexp_replace(o.customer_phone, '[^0-9]', '', 'g') as phone_key,
    o.created_at >= s.starts as is_current
  from public.orders o
  join permitted p on p.id = o.store_id
  cross join span s
  where o.created_at >= s.prev_starts and o.created_at < s.ends
), first_orders as (
  select regexp_replace(o.customer_phone, '[^0-9]', '', 'g') as phone_key, min(o.created_at) as first_at
  from public.orders o join permitted p on p.id = o.store_id
  group by 1
), customers as (
  select distinct o.is_current, o.phone_key,
    f.first_at >= case when o.is_current then s.starts else s.prev_starts end as is_new
  from placed o join first_orders f on f.phone_key = o.phone_key cross join span s
  where o.phone_key <> '' and o.status not in ('cancelled', 'rejected')
), items as (
  select o.is_current, sum(i.quantity)::bigint as quantity
  from public.order_items i join placed o on o.id = i.order_id
  where o.status not in ('cancelled', 'rejected')
  group by o.is_current
), card as (
  select c.is_current,
    (select count(*) from placed o where o.is_current = c.is_current) as orders,
    (select count(*) from placed o where o.is_current = c.is_current and o.status = 'completed') as completed_orders,
    (select count(*) from customers x where x.is_current = c.is_current) as customers,
    (select count(*) from customers x where x.is_current = c.is_current and x.is_new) as new_customers,
    coalesce((select quantity from items x where x.is_current = c.is_current), 0) as items_sold
  from (values (true), (false)) c(is_current)
), daily_orders as (
  select d.day::date as day, count(o.id)::bigint as total
  from span s
  cross join lateral generate_series(p_from, p_to, interval '1 day') d(day)
  left join placed o on o.is_current and (o.created_at at time zone 'Asia/Ho_Chi_Minh')::date = d.day::date
  group by d.day
), product_totals as (
  -- Money of a period: paid orders by the day they were confirmed paid, as the revenue chart.
  select max(i.product_name_snapshot) as product_name, sum(i.quantity)::bigint as quantity,
    sum(i.quantity::bigint * i.unit_price_snapshot_vnd)::bigint as revenue
  from public.orders o
  join permitted p on p.id = o.store_id
  cross join span s
  join public.order_items i on i.order_id = o.id and i.store_id = o.store_id
  where o.payment_status = 'paid' and o.status not in ('cancelled', 'rejected')
    and o.payment_confirmed_at >= s.starts and o.payment_confirmed_at < s.ends
  group by i.product_id, case when i.product_id is null then i.product_name_snapshot end
), top_customers as (
  select max(customer_name) as customer_name, count(*) as order_count, phone_key
  from placed where is_current and phone_key <> '' group by phone_key
)
select case when not exists (select 1 from permitted) then null else jsonb_build_object(
  'days', (select days from span),
  'current', (select to_jsonb(c) - 'is_current' from card c where c.is_current),
  'previous', (select to_jsonb(c) - 'is_current' from card c where not c.is_current),
  'statuses', jsonb_build_object(
    'delivering', (select count(*) from placed where is_current and status = 'out_for_delivery'),
    'completed', (select count(*) from placed where is_current and status = 'completed'),
    'pending', (select count(*) from placed where is_current and status in ('pending', 'confirmed', 'preparing', 'ready')),
    'cancelled', (select count(*) from placed where is_current and status in ('cancelled', 'rejected'))),
  'daily_orders', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'total', total) order by day) from daily_orders), '[]'::jsonb),
  'top_revenue_products', coalesce((select jsonb_agg(to_jsonb(t)) from (
    select product_name, quantity, revenue from product_totals order by revenue desc, product_name limit 5) t), '[]'::jsonb),
  'top_customers', coalesce((select jsonb_agg(to_jsonb(t)) from (
    select customer_name, order_count from top_customers order by order_count desc, customer_name, phone_key limit 5) t), '[]'::jsonb)
) end;
$$;

-- get_merchant_insights (202612100005) over a given period instead of the last p_days days.
create function public.get_merchant_insights_range(p_store_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = '' as $$
with permitted as (
  select p_store_id as id where public.has_store_role(p_store_id) and public.growdesk_session_is_active()
), span as (
  select * from public.merchant_overview_bounds(p_from, p_to)
), orders_in as (
  select o.*, regexp_replace(o.customer_phone, '[^0-9]', '', 'g') as phone_key,
    o.created_at at time zone 'Asia/Ho_Chi_Minh' as local_at
  from public.orders o
  join permitted p on p.id = o.store_id
  cross join span s
  where o.created_at >= s.starts and o.created_at < s.ends
), sold as (
  select * from orders_in where status not in ('cancelled', 'rejected')
), paid as (
  select * from sold where payment_status = 'paid'
), first_orders as (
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

-- get_merchant_payment_split (202612250002) over a given period.
create function public.get_merchant_payment_split_range(p_store_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = '' as $$
with span as (
  select * from public.merchant_overview_bounds(p_from, p_to)
), permitted as (
  select p_store_id as id where public.has_store_role(p_store_id) and public.growdesk_session_is_active()
), paid as (
  select o.total_vnd,
    case
      when o.payment_method in ('cash_on_pickup', 'cash_on_delivery') then 'cash'
      when o.payment_method = 'bank_transfer' then 'transfer'
      when o.payment_method = 'pay_at_counter' and o.counter_payment_method = 'cash' then 'cash'
      when o.payment_method = 'pay_at_counter' and o.counter_payment_method = 'bank_transfer' then 'transfer'
      else 'unknown'
    end as method
  from public.orders o
  join permitted p on p.id = o.store_id
  cross join span s
  where o.payment_status = 'paid'
    and o.status not in ('cancelled', 'rejected')
    and o.payment_confirmed_at >= s.starts and o.payment_confirmed_at < s.ends
), line as (
  select m.method, count(paid.total_vnd)::bigint as orders, coalesce(sum(paid.total_vnd), 0)::bigint as amount
  from (values ('cash'), ('transfer'), ('unknown')) m(method)
  left join paid on paid.method = m.method
  group by m.method
)
select case when not exists (select 1 from permitted) then null else jsonb_build_object(
  'days', (select days from span),
  'cash', (select jsonb_build_object('orders', orders, 'amount', amount) from line where method = 'cash'),
  'transfer', (select jsonb_build_object('orders', orders, 'amount', amount) from line where method = 'transfer'),
  'unknown', (select jsonb_build_object('orders', orders, 'amount', amount) from line where method = 'unknown')
) end;
$$;

revoke all on function public.get_merchant_overview_range(uuid, date, date) from public, anon;
revoke all on function public.get_merchant_insights_range(uuid, date, date) from public, anon;
revoke all on function public.get_merchant_payment_split_range(uuid, date, date) from public, anon;
grant execute on function public.get_merchant_overview_range(uuid, date, date) to authenticated;
grant execute on function public.get_merchant_insights_range(uuid, date, date) to authenticated;
grant execute on function public.get_merchant_payment_split_range(uuid, date, date) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Rollback (by hand):
--   drop function public.get_merchant_overview_range(uuid, date, date);
--   drop function public.get_merchant_insights_range(uuid, date, date);
--   drop function public.get_merchant_payment_split_range(uuid, date, date);
--   drop function public.merchant_overview_bounds(date, date);
