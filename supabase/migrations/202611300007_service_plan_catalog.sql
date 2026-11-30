-- Service plans managed by platform admins (phase 1).
--
-- Before: two plans hard-coded everywhere ('basic' 49.000₫, 'plus' 99.000₫, one month each,
-- "premium" = plan 'plus'). After:
--   * public.service_plans is the catalog (draft → active → retired); 'basic' and 'plus' are
--     seeded with their current prices, so active subscriptions are unaffected.
--   * Each payment snapshots its price (amount_vnd, unchanged) and its length (period_months),
--     so editing a plan never changes what someone already paid for or a pending transfer.
--   * Each approved payment has a start (valid_from). A cheaper plan bought as a renewal starts
--     when the current period ends instead of replacing the current plan at once.
--   * Features (promotions, custom_domains, appearance) come from the current plan; the database
--     checks them per feature instead of "plan = plus".
-- Limits and trial days are stored but only enforced in phase 2.
begin;

-- ---------------------------------------------------------------------------
-- 1. Catalog
-- ---------------------------------------------------------------------------
create table public.service_plans (
  code text primary key check (code ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (char_length(trim(name)) between 2 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  price_vnd integer not null check (price_vnd between 0 and 100000000),
  billing_months integer not null default 1 check (billing_months between 1 and 36),
  trial_days integer not null default 0 check (trial_days between 0 and 365),
  features text[] not null default '{}' check (features <@ array['promotions', 'custom_domains', 'appearance']::text[]),
  highlights text[] not null default '{}' check (cardinality(highlights) <= 12),
  product_limit integer check (product_limit between 0 and 10000000),
  staff_limit integer check (staff_limit between 0 and 10000000),
  monthly_order_limit integer check (monthly_order_limit between 0 and 10000000),
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  sort_order integer not null default 0 check (sort_order between -1000 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A plan on sale must be paid by bank transfer, so it needs a real price (free plans: phase 2).
  check (status <> 'active' or price_vnd >= 1000)
);

alter table public.service_plans enable row level security;
revoke all on public.service_plans from public, anon, authenticated;
grant select on public.service_plans to anon, authenticated;
grant insert, update, delete on public.service_plans to authenticated;
-- Plans on sale or retired are public (pricing page, names of past payments); drafts are admin-only.
create policy service_plans_read on public.service_plans for select to anon, authenticated
  using (status <> 'draft' or (select public.is_platform_admin()));
create policy service_plans_admin_write on public.service_plans for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

insert into public.service_plans (code, name, description, price_vnd, billing_months, features, highlights, status, sort_order) values
  ('basic', 'Gói Cơ bản', 'Đủ để mở quán trực tuyến và nhận đơn.', 49000, 1, '{}',
    array['Website riêng', 'Thống kê doanh thu', 'Quản lý đơn hàng', 'Quản lý thực đơn', 'Xem đánh giá'], 'active', 10),
  ('plus', 'Gói Nâng cao', 'Thêm công cụ bán hàng và thương hiệu riêng.', 99000, 1, array['promotions', 'custom_domains', 'appearance'],
    array['Website riêng', 'Thống kê doanh thu', 'Quản lý đơn hàng', 'Quản lý thực đơn', 'Xem đánh giá',
      'Tạo mã khuyến mãi', 'Kết nối tên miền riêng', 'Chỉnh sửa giao diện'], 'active', 20);

-- Existing drafts become draft plans (codes draft-<id prefix>); the old table is left untouched.
insert into public.service_plans (code, name, description, price_vnd, billing_months, trial_days, features,
  product_limit, staff_limit, monthly_order_limit, status, created_at, updated_at)
select 'draft-' || left(replace(d.id::text, '-', ''), 12), d.name, d.description, d.price_vnd, d.billing_months, d.trial_days,
  array_remove(array[
    case when (d.features->>'promotions')::boolean then 'promotions' end,
    case when (d.features->>'custom_domains')::boolean then 'custom_domains' end,
    case when (d.features->>'appearance')::boolean then 'appearance' end], null),
  d.product_limit, d.staff_limit, d.order_limit,
  case when d.status = 'retired' then 'retired' else 'draft' end, d.created_at, d.updated_at
from public.service_plan_drafts d;

-- ---------------------------------------------------------------------------
-- 2. Payments: drop hard-coded plan/price checks, snapshot the period, add a start date
-- ---------------------------------------------------------------------------
do $$
declare constraint_name text;
begin
  -- The checks on plan/amount and the plus-only upgrade check were declared inline without names.
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.merchant_plan_payments'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~ '\mplan\M'
  loop
    execute format('alter table public.merchant_plan_payments drop constraint %I', constraint_name);
  end loop;
end $$;

alter table public.merchant_plan_payments
  add column period_months integer not null default 1 check (period_months between 1 and 36),
  add column valid_from timestamptz,
  add constraint merchant_plan_payments_amount_positive check (amount_vnd > 0),
  add constraint merchant_plan_payments_upgrade_pair
    check ((upgrade_amount_vnd is null) = (upgrade_expires_at is null)),
  add constraint merchant_plan_payments_plan_fkey
    foreign key (plan) references public.service_plans(code) on update cascade on delete restrict;

-- Start of existing approved periods: one month before expiry, never before payment
-- (an upgrade starts when it was paid; an early renewal starts when the previous period ended).
update public.merchant_plan_payments
set valid_from = greatest(paid_at, valid_until - interval '1 month')
where status = 'approved';
alter table public.merchant_plan_payments
  add constraint merchant_plan_payments_valid_from check (status <> 'approved' or valid_from is not null);

-- ---------------------------------------------------------------------------
-- 3. Current plan and features
-- ---------------------------------------------------------------------------
-- The plan in force for an account now: an approved period that has started and not ended.
-- Overlaps (an upgrade inside the period) resolve to the higher monthly price.
create function public.merchant_current_plan(target_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select p.plan from public.merchant_plan_payments p
  where p.user_id = target_user and p.status = 'approved' and p.valid_from <= now() and p.valid_until > now()
  order by p.amount_vnd::numeric / p.period_months desc, p.valid_until desc
  limit 1;
$$;
revoke all on function public.merchant_current_plan(uuid) from public, anon, authenticated;

-- Features a store may use. Platform admins and legacy stores (no billing owner) keep everything.
create function public.store_plan_features(target_store uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select case
    when public.is_platform_admin() then array['promotions', 'custom_domains', 'appearance']::text[]
    when not exists (select 1 from public.stores s where s.id = target_store and public.has_store_role(s.id)) then '{}'::text[]
    when (select s.billing_owner_id from public.stores s where s.id = target_store) is null
      then array['promotions', 'custom_domains', 'appearance']::text[]
    else coalesce((
      select sp.features from public.service_plans sp
      where sp.code = public.merchant_current_plan((select s.billing_owner_id from public.stores s where s.id = target_store))
    ), '{}'::text[])
  end;
$$;

create function public.merchant_plan_has_feature(target_store uuid, feature text)
returns boolean language sql stable security definer set search_path = '' as $$
  select feature = any(public.store_plan_features(target_store));
$$;

-- Kept for older callers: true when the store's plan unlocks any paid feature.
create or replace function public.has_merchant_premium(target_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select cardinality(public.store_plan_features(target_store)) > 0;
$$;

-- Plan summary for the signed-in account (merchant plan page).
create function public.my_merchant_plan_status()
returns table(current_plan text, current_until timestamptz, access_until timestamptz, next_plan text, next_from timestamptz)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select * from public.merchant_plan_payments where user_id = auth.uid() and status = 'approved' and valid_until > now()
  ), now_plan as (
    select public.merchant_current_plan(auth.uid()) as plan
  )
  select
    (select plan from now_plan),
    (select max(m.valid_until) from mine m where m.plan = (select plan from now_plan) and m.valid_from <= now()),
    (select max(m.valid_until) from mine m),
    (select m.plan from mine m where m.valid_from > now() order by m.valid_from limit 1),
    (select min(m.valid_from) from mine m where m.valid_from > now());
$$;

revoke all on function public.store_plan_features(uuid), public.merchant_plan_has_feature(uuid, text),
  public.my_merchant_plan_status() from public, anon, authenticated;
grant execute on function public.store_plan_features(uuid), public.merchant_plan_has_feature(uuid, text),
  public.my_merchant_plan_status() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Buying, upgrading and confirming
-- ---------------------------------------------------------------------------
-- Same rules as before, driven by the catalog:
--   * no current plan, or the same plan → buy / renew at the catalog price for its period;
--   * a plan with a higher monthly price → upgrade now, pay the monthly difference for the time
--     left, keep the end date;
--   * a plan with a lower or equal monthly price → bought as the next period (starts at expiry).
create or replace function public.request_merchant_plan(requested_plan text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  buyer uuid := auth.uid();
  wanted public.service_plans%rowtype;
  current_code text;
  current_monthly numeric;
  expiry timestamptz;
  wanted_monthly numeric;
  upgrade_price integer;
begin
  select * into wanted from public.service_plans where code = requested_plan and status = 'active';
  if buyer is null or not found then raise exception 'invalid_plan'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 142));
  if exists (select 1 from public.store_members m join public.stores s on s.id = m.store_id
    where m.user_id = buyer and s.billing_owner_id is distinct from buyer) then
    raise exception 'existing_store';
  end if;
  perform public.expire_merchant_plan_upgrades(buyer);
  if exists (select 1 from public.merchant_plan_payments where user_id = buyer and status = 'pending') then return; end if;

  current_code := public.merchant_current_plan(buyer);
  wanted_monthly := wanted.price_vnd::numeric / wanted.billing_months;
  if current_code is not null and current_code <> wanted.code then
    select p.amount_vnd::numeric / p.period_months, p.valid_until into current_monthly, expiry
    from public.merchant_plan_payments p
    where p.user_id = buyer and p.status = 'approved' and p.plan = current_code and p.valid_from <= now() and p.valid_until > now()
    order by p.valid_until desc limit 1;
    if wanted_monthly > current_monthly then
      upgrade_price := greatest(1, ceil((wanted_monthly - current_monthly) * extract(epoch from (expiry - now()))
        / extract(epoch from (expiry - (expiry - interval '1 month')))))::integer;
      insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months, upgrade_amount_vnd, upgrade_expires_at)
        values (buyer, wanted.code, wanted.price_vnd, wanted.billing_months, upgrade_price, expiry);
      return;
    end if;
  end if;
  insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months)
    values (buyer, wanted.code, wanted.price_vnd, wanted.billing_months);
end;
$$;

-- Same as 202611160015 apart from the period: an upgrade starts now and keeps the end date;
-- anything else starts when the account's paid time ends and lasts its own period_months.
create or replace function public.confirm_merchant_plan_transfer(payment_code text, received_amount integer, transaction_id text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  payment public.merchant_plan_payments%rowtype;
  buyer uuid;
  prior_expiry timestamptz;
  starts timestamptz;
begin
  if transaction_id is null or char_length(transaction_id) not between 1 and 120 then
    raise exception 'invalid_transaction_id';
  end if;
  select user_id into buyer from public.merchant_plan_payments where transfer_code = payment_code;
  if not found then return 'unknown_code'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 142));
  select * into payment from public.merchant_plan_payments where transfer_code = payment_code for update;
  if payment.status in ('approved', 'needs_review') then return 'already_paid'; end if;
  if payment.status = 'cancelled' then
    if received_amount is null or received_amount <= 0 then return 'amount_mismatch'; end if;
    update public.merchant_plan_payments set status = 'needs_review', paid_at = now(),
      sepay_transaction_id = transaction_id, received_amount_vnd = received_amount
      where id = payment.id;
    return 'cancelled_payment_needs_review';
  end if;
  if received_amount is distinct from coalesce(payment.upgrade_amount_vnd, payment.amount_vnd) then return 'amount_mismatch'; end if;

  select max(valid_until) into prior_expiry from public.merchant_plan_payments
    where user_id = buyer and status = 'approved';
  starts := case when payment.upgrade_expires_at is not null then now() else greatest(now(), coalesce(prior_expiry, now())) end;
  update public.merchant_plan_payments set status = 'approved', paid_at = now(),
    sepay_transaction_id = transaction_id,
    valid_from = starts,
    valid_until = coalesce(payment.upgrade_expires_at, starts + make_interval(months => payment.period_months))
    where id = payment.id;
  if payment.upgrade_expires_at <= now() then return 'upgrade_paid_after_expiry'; end if;
  return 'activated';
exception when unique_violation then
  return 'duplicate_transaction';
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Feature checks per feature instead of "premium"
-- ---------------------------------------------------------------------------
drop policy promotions_paid_plan on public.store_promotions;
create policy promotions_paid_plan on public.store_promotions as restrictive
  for all to authenticated using ((select public.merchant_plan_has_feature(store_id, 'promotions')))
  with check ((select public.merchant_plan_has_feature(store_id, 'promotions')));

drop policy custom_domains_paid_plan_insert on public.store_domains;
drop policy custom_domains_paid_plan_update on public.store_domains;
create policy custom_domains_paid_plan_insert on public.store_domains as restrictive
  for insert to authenticated with check (domain_type <> 'custom' or (select public.merchant_plan_has_feature(store_id, 'custom_domains')));
create policy custom_domains_paid_plan_update on public.store_domains as restrictive
  for update to authenticated using (domain_type <> 'custom' or (select public.merchant_plan_has_feature(store_id, 'custom_domains')))
  with check (domain_type <> 'custom' or (select public.merchant_plan_has_feature(store_id, 'custom_domains')));

-- Same body as 202611180001_store_banner_slideshow.sql; the check is now the appearance feature.
create or replace function public.enforce_merchant_appearance_plan()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and new.billing_owner_id is distinct from old.billing_owner_id then
    raise exception 'billing_owner_is_read_only';
  end if;
  if current_user = 'authenticated'
    and row(new.logo_url, new.banner_url, new.banner_urls, new.theme_preset, new.storefront_layout,
      new.storefront_section_order, new.storefront_hidden_sections, new.storefront_style)
      is distinct from row(old.logo_url, old.banner_url, old.banner_urls, old.theme_preset, old.storefront_layout,
      old.storefront_section_order, old.storefront_hidden_sections, old.storefront_style)
    and not public.merchant_plan_has_feature(old.id, 'appearance') then
    raise exception 'premium_plan_required';
  end if;
  return new;
end;
$$;

commit;
