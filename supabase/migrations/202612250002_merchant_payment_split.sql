-- Cash vs bank transfer on the dashboard (/dashboard, under the 7-day orders chart).
--
-- Money is counted the way the end-of-day report counts it (src/lib/day-report.ts): paid orders whose
-- payment_confirmed_at falls in the last p_days days (Vietnam time, today included), cancelled or
-- rejected orders left out. Cash: cash_on_pickup, cash_on_delivery and table bills paid in cash;
-- transfer: bank_transfer (QR when ordering online) and table bills paid by transfer; table bills paid
-- before counter_payment_method existed (202612040005) are "unknown".
--
-- Same access as get_merchant_overview (202612100005), whose revenue figures every member already sees:
-- a member of the store with a live session, computed in the database (no order rows to the browser).

begin;

-- Paid orders of a store by payment time: this function, the overview revenue and the day report.
create index if not exists orders_store_paid_at_idx on public.orders (store_id, payment_confirmed_at)
  where payment_status = 'paid';

create function public.get_merchant_payment_split(p_store_id uuid, p_days integer default 7)
returns jsonb
language sql stable security definer set search_path = '' as $$
with bounds as (
  select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today, least(greatest(coalesce(p_days, 7), 1), 90) as days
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
  cross join bounds b
  where o.payment_status = 'paid'
    and o.status not in ('cancelled', 'rejected')
    and o.payment_confirmed_at >= ((b.today - (b.days - 1))::timestamp at time zone 'Asia/Ho_Chi_Minh')
    and o.payment_confirmed_at < ((b.today + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh')
), line as (
  select m.method, count(paid.total_vnd)::bigint as orders, coalesce(sum(paid.total_vnd), 0)::bigint as amount
  from (values ('cash'), ('transfer'), ('unknown')) m(method)
  left join paid on paid.method = m.method
  group by m.method
)
select case when not exists (select 1 from permitted) then null else jsonb_build_object(
  'days', (select days from bounds),
  'cash', (select jsonb_build_object('orders', orders, 'amount', amount) from line where method = 'cash'),
  'transfer', (select jsonb_build_object('orders', orders, 'amount', amount) from line where method = 'transfer'),
  'unknown', (select jsonb_build_object('orders', orders, 'amount', amount) from line where method = 'unknown')
) end;
$$;

revoke all on function public.get_merchant_payment_split(uuid, integer) from public, anon;
grant execute on function public.get_merchant_payment_split(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Rollback (by hand):
--   drop function public.get_merchant_payment_split(uuid, integer);
--   drop index public.orders_store_paid_at_idx;
