-- Customers page (/dashboard/customers), decided 2026-12-06: owner and manager only (marketing.manage).
--   A customer is a phone number: store_customer_key() keeps the digits and turns 84xxxxxxxxx into
--   0xxxxxxxxx, so "+84 912 345 678" and "0912345678" are the same customer. Dine-in rounds have no phone
--   and are not customers. Orders = orders not cancelled or rejected; spent = those of them paid.
--   Groups: new (first order in the last 30 days), loyal (3 orders or more), lapsed (no order for 30 days).
--   store_customers(): the list with search, group, sort and paging (also the CSV export, up to 10000).
--   store_customer_detail(): one customer: figures, last delivery address, favourite dishes, orders.
-- Rerunning: safe.
begin;

create or replace function public.store_customer_key(p_phone text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case when d like '84%' and length(d) = 11 then '0' || substr(d, 3) else d end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) digits;
$$;

create index if not exists orders_store_customer_key_idx
  on public.orders(store_id, public.store_customer_key(customer_phone)) where customer_phone is not null;

/** Customers of a store with their figures; one page of them, and the size of each group. */
create or replace function public.store_customers(
  p_store uuid, p_search text default '', p_segment text default 'all', p_sort text default 'spent',
  p_limit integer default 50, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := btrim(coalesce(p_search, ''));
  v_like text;
  v_digits text;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 10000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  if not public.has_store_permission(p_store, 'marketing.manage') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if coalesce(p_segment, '') not in ('all', 'new', 'loyal', 'lapsed') or coalesce(p_sort, '') not in ('spent', 'orders', 'recent', 'name')
    or char_length(v_search) > 100 then
    raise exception 'invalid filter' using errcode = '22023';
  end if;
  v_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits := regexp_replace(v_search, '\D', '', 'g');

  with customers as (
    select public.store_customer_key(o.customer_phone) as key,
      (array_agg(o.customer_name order by o.created_at desc))[1] as name,
      (array_agg(o.customer_phone order by o.created_at desc))[1] as phone,
      (array_agg(o.customer_email order by o.created_at desc) filter (where coalesce(o.customer_email, '') <> ''))[1] as email,
      count(*) filter (where o.status not in ('cancelled', 'rejected')) as orders,
      coalesce(sum(o.total_vnd) filter (where o.status not in ('cancelled', 'rejected') and o.payment_status = 'paid'), 0) as spent,
      count(*) filter (where o.status not in ('cancelled', 'rejected') and o.fulfillment = 'delivery') as delivery_orders,
      min(o.created_at) as first_at, max(o.created_at) as last_at,
      bool_or(o.customer_user_id is not null) as has_account
    from public.orders o
    where o.store_id = p_store and o.customer_phone is not null
    group by 1
    having length(public.store_customer_key(min(o.customer_phone))) >= 8
  ), tagged as (
    select c.*, c.first_at >= now() - interval '30 days' as is_new, c.orders >= 3 as is_loyal,
      c.last_at < now() - interval '30 days' as is_lapsed
    from customers c
  ), matched as (
    select * from tagged t
    where v_search = '' or t.name ilike v_like or (length(v_digits) >= 3 and t.key like '%' || v_digits || '%')
  ), filtered as (
    select * from matched m
    where p_segment = 'all' or (p_segment = 'new' and m.is_new) or (p_segment = 'loyal' and m.is_loyal) or (p_segment = 'lapsed' and m.is_lapsed)
  ), page as (
    select f.*, row_number() over (order by
      case when p_sort = 'spent' then f.spent end desc nulls last,
      case when p_sort = 'orders' then f.orders end desc nulls last,
      case when p_sort = 'name' then lower(f.name) end asc nulls last,
      f.last_at desc, f.key) as position
    from filtered f
  )
  select jsonb_build_object(
    'summary', (select jsonb_build_object('customers', count(*), 'returning', count(*) filter (where orders >= 2),
      'new', count(*) filter (where is_new), 'spent', coalesce(sum(spent), 0)) from tagged),
    'segments', (select jsonb_build_object('all', count(*), 'new', count(*) filter (where is_new),
      'loyal', count(*) filter (where is_loyal), 'lapsed', count(*) filter (where is_lapsed)) from matched),
    'total', (select count(*) from filtered),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'phone', p.phone, 'email', p.email,
      'orders', p.orders, 'spent', p.spent, 'delivery_orders', p.delivery_orders, 'first_at', p.first_at, 'last_at', p.last_at,
      'has_account', p.has_account, 'is_new', p.is_new, 'is_loyal', p.is_loyal, 'is_lapsed', p.is_lapsed) order by p.position)
      from page p where p.position > v_offset and p.position <= v_offset + v_limit), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

/** One customer of the store (by store_customer_key): figures, last delivery address, top dishes, latest orders. */
create or replace function public.store_customer_detail(p_store uuid, p_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not public.has_store_permission(p_store, 'marketing.manage') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if coalesce(p_key, '') !~ '^\d{8,15}$' then return null; end if;

  with mine as (
    select o.* from public.orders o
    where o.store_id = p_store and o.customer_phone is not null and public.store_customer_key(o.customer_phone) = p_key
  ), sold as (
    select * from mine where status not in ('cancelled', 'rejected')
  )
  select case when not exists (select 1 from mine) then null else jsonb_build_object(
    'key', p_key,
    'name', (select customer_name from mine order by created_at desc limit 1),
    'phone', (select customer_phone from mine order by created_at desc limit 1),
    'email', (select customer_email from mine where coalesce(customer_email, '') <> '' order by created_at desc limit 1),
    'address', (select delivery_address from mine where coalesce(delivery_address, '') <> '' order by created_at desc limit 1),
    'has_account', (select bool_or(customer_user_id is not null) from mine),
    'orders', (select count(*) from sold),
    'cancelled', (select count(*) from mine where status in ('cancelled', 'rejected')),
    'spent', (select coalesce(sum(total_vnd), 0) from sold where payment_status = 'paid'),
    'delivery_orders', (select count(*) from sold where fulfillment = 'delivery'),
    'pickup_orders', (select count(*) from sold where fulfillment = 'pickup'),
    'first_at', (select min(created_at) from mine),
    'last_at', (select max(created_at) from mine),
    'dishes', coalesce((select jsonb_agg(jsonb_build_object('name', d.name, 'quantity', d.quantity, 'orders', d.orders) order by d.quantity desc, d.name)
      from (select i.product_name_snapshot as name, sum(i.quantity)::integer as quantity, count(distinct i.order_id)::integer as orders
        from public.order_items i join sold s on s.id = i.order_id and s.store_id = i.store_id
        group by i.product_name_snapshot order by sum(i.quantity) desc, i.product_name_snapshot limit 5) d), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'public_code', r.public_code, 'created_at', r.created_at,
      'status', r.status, 'payment_status', r.payment_status, 'payment_method', r.payment_method, 'fulfillment', r.fulfillment,
      'total_vnd', r.total_vnd) order by r.created_at desc)
      from (select * from mine order by created_at desc limit 50) r), '[]'::jsonb)
  ) end into v_result;
  return v_result;
end;
$$;

-- store_customer_key stays executable by everyone: the orders index evaluates it on every insert.
revoke all on function public.store_customers(uuid, text, text, text, integer, integer),
  public.store_customer_detail(uuid, text) from public, anon, authenticated;
grant execute on function public.store_customers(uuid, text, text, text, integer, integer),
  public.store_customer_detail(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): drop function public.store_customer_detail(uuid, text),
--   public.store_customers(uuid, text, text, text, integer, integer);
--   drop index public.orders_store_customer_key_idx; drop function public.store_customer_key(text);
