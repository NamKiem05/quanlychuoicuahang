-- Plan tiers (2026-12-13): cash shifts, customers and reading a menu from photos become plan features.
-- Function bodies are the live prod definitions with only the plan check added.

alter table public.service_plans drop constraint service_plans_features_check;
alter table public.service_plans add constraint service_plans_features_check
  check (features <@ array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import']::text[]);

CREATE OR REPLACE FUNCTION public.store_plan_features(target_store uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when public.is_platform_admin() then array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import']::text[]
    when not exists (select 1 from public.stores s where s.id = target_store and public.has_store_role(s.id)) then '{}'::text[]
    when (select s.billing_owner_id from public.stores s where s.id = target_store) is null
      then array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import']::text[]
    else coalesce((
      select sp.features from public.service_plans sp
      where sp.code = public.merchant_current_plan((select s.billing_owner_id from public.stores s where s.id = target_store))
    ), '{}'::text[])
  end;
$function$;

-- Opening a shift needs a plan with cash shifts; closing and handing over an open shift stay allowed.
CREATE OR REPLACE FUNCTION public.can_run_cash_shift(p_store uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (public.has_store_permission(p_store, 'payments.collect') or public.has_store_permission(p_store, 'orders.deliver'))
    and public.merchant_plan_has_feature(p_store, 'cash_shifts');
$function$;

-- Staff on a plan without cash shifts take money without opening a shift.
CREATE OR REPLACE FUNCTION public.require_open_cash_shift_for_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.payment_status = 'paid'
    and old.payment_status is distinct from 'paid'
    and auth.uid() is not null
    and new.payment_confirmed_by = auth.uid()
    -- Staff members only: the owner (role 'owner') needs no shift.
    and public.has_store_role(new.store_id, array['staff']::public.store_member_role[])
    -- Only plans with cash shifts (202612130003) ask staff to open one.
    and public.merchant_plan_has_feature(new.store_id, 'cash_shifts')
    and not exists (
      select 1 from public.store_cash_shifts s
      where s.store_id = new.store_id and s.user_id = auth.uid() and s.closed_at is null
    ) then
    raise exception 'cash shift required' using errcode = 'P0001',
      hint = 'Open a cash shift before taking money for an order.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.store_customers(p_store uuid, p_search text DEFAULT ''::text, p_segment text DEFAULT 'all'::text, p_sort text DEFAULT 'spent'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if not public.merchant_plan_has_feature(p_store, 'customers') then
    raise exception 'plan feature required' using errcode = '42501';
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
$function$;

CREATE OR REPLACE FUNCTION public.store_customer_detail(p_store uuid, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  if not public.has_store_permission(p_store, 'marketing.manage') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not public.merchant_plan_has_feature(p_store, 'customers') then
    raise exception 'plan feature required' using errcode = '42501';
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
$function$;

-- Catalogue: Gói Nâng cao gets the new features, Gói Cơ bản keeps up to 2 staff members.
update public.service_plans
set features = array(select distinct f from unnest(features || array['cash_shifts', 'customers', 'ai_menu_import']) f order by f)
where code = 'plus';

update public.service_plans set staff_limit = 2 where code = 'basic';

-- "Kết nối tên miền riêng" is hidden in the food-only MVP, so it is no longer advertised.
update public.service_plans set highlights = array[
  'Website đặt món riêng', 'Quản lý thực đơn và đơn hàng', 'Gọi món tại bàn qua mã QR', 'Màn hình bếp',
  'Báo đơn mới kể cả khi khóa máy', 'Báo cáo cuối ngày', 'Đánh giá của khách'
] where code = 'basic';

update public.service_plans set highlights = array[
  'Mọi chức năng của Gói Cơ bản', 'Không giới hạn nhân viên', 'Đối soát ca và quản lý ca',
  'Quản lý khách hàng, xuất danh sách', 'Đọc thực đơn từ ảnh', 'Tạo mã khuyến mãi', 'Chỉnh sửa giao diện và banner'
] where code = 'plus';
