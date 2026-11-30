-- Service plans, phase 2: free trials, plan limits, usage and invoices from the catalog.
--
-- Trials: a plan with trial_days > 0 starts at once, without a transfer, for an account that has
-- never had a plan (one trial per account). The trial is an approved payment with amount 0 and
-- is_trial = true, so revenue totals (sums of amount_vnd) are unchanged. Paying during a trial
-- buys the period that starts when the trial ends.
--
-- Limits of the current plan (null = unlimited; legacy stores and stores without a current plan
-- have no limits, other checks already gate them):
--   product_limit        products in the store (any status)
--   staff_limit          staff members, plus pending invitations when inviting
--   monthly_order_limit  orders placed this calendar month (Vietnam time), not counting
--                        rejected or cancelled ones
begin;

-- ---------------------------------------------------------------------------
-- 1. Trials
-- ---------------------------------------------------------------------------
alter table public.merchant_plan_payments add column is_trial boolean not null default false;

do $$
declare constraint_name text;
begin
  -- "approved ⇔ paid, transferred and dated" (202611160013) becomes: a trial needs no transfer.
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.merchant_plan_payments'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%(status = ''approved''::text) =%'
  loop
    execute format('alter table public.merchant_plan_payments drop constraint %I', constraint_name);
  end loop;
end $$;
alter table public.merchant_plan_payments
  drop constraint merchant_plan_payments_amount_positive,
  add constraint merchant_plan_payments_approved_check
    check ((status = 'approved') = (paid_at is not null and valid_until is not null and (sepay_transaction_id is not null or is_trial))),
  add constraint merchant_plan_payments_amount_check
    check (case when is_trial then amount_vnd = 0 and status = 'approved' else amount_vnd > 0 end);

-- One trial per account: only before any plan was ever active or paid.
create function public.merchant_trial_available(target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user is not null and not exists (
    select 1 from public.merchant_plan_payments p
    where p.user_id = target_user and (p.is_trial or p.status in ('approved', 'needs_review'))
  );
$$;
revoke all on function public.merchant_trial_available(uuid) from public, anon, authenticated;

create function public.my_merchant_trial()
returns table(available boolean, trial_plan text, trial_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select public.merchant_trial_available(auth.uid()),
    (select p.plan from public.merchant_plan_payments p where p.user_id = auth.uid() and p.is_trial and p.valid_until > now() limit 1),
    (select p.valid_until from public.merchant_plan_payments p where p.user_id = auth.uid() and p.is_trial and p.valid_until > now() limit 1);
$$;
revoke all on function public.my_merchant_trial() from public, anon, authenticated;
grant execute on function public.my_merchant_trial() to authenticated;

-- Same as 202611300007 plus the trial branch, and no prorated "upgrade" out of a trial
-- (a plan bought during a trial starts when the trial ends).
create or replace function public.request_merchant_plan(requested_plan text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  buyer uuid := auth.uid();
  wanted public.service_plans%rowtype;
  current_code text;
  current_monthly numeric;
  current_is_trial boolean;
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

  if wanted.trial_days > 0 and public.merchant_trial_available(buyer) then
    insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months, status, paid_at, valid_from, valid_until, is_trial)
      values (buyer, wanted.code, 0, 1, 'approved', now(), now(), now() + make_interval(days => wanted.trial_days), true);
    return;
  end if;

  current_code := public.merchant_current_plan(buyer);
  wanted_monthly := wanted.price_vnd::numeric / wanted.billing_months;
  if current_code is not null and current_code <> wanted.code then
    select p.amount_vnd::numeric / p.period_months, p.valid_until, p.is_trial into current_monthly, expiry, current_is_trial
    from public.merchant_plan_payments p
    where p.user_id = buyer and p.status = 'approved' and p.plan = current_code and p.valid_from <= now() and p.valid_until > now()
    order by p.valid_until desc limit 1;
    if not current_is_trial and wanted_monthly > current_monthly then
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

-- ---------------------------------------------------------------------------
-- 2. Limits
-- ---------------------------------------------------------------------------
-- Limits of the store's current plan; no row (all unlimited) for legacy stores or no plan.
create function public.store_plan_limits(target_store uuid)
returns table(plan_code text, product_limit integer, staff_limit integer, monthly_order_limit integer)
language sql stable security definer set search_path = '' as $$
  select sp.code, sp.product_limit, sp.staff_limit, sp.monthly_order_limit
  from public.stores s
  join public.service_plans sp on sp.code = public.merchant_current_plan(s.billing_owner_id)
  where s.id = target_store and s.billing_owner_id is not null;
$$;
revoke all on function public.store_plan_limits(uuid) from public, anon, authenticated;

create function public.store_month_order_count(target_store uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.orders o
  where o.store_id = target_store
    and o.created_at >= (date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh')
    and o.status not in ('rejected', 'cancelled');
$$;
revoke all on function public.store_month_order_count(uuid) from public, anon, authenticated;

-- Triggers lock per store so two concurrent inserts cannot both pass the last free slot.
create function public.enforce_plan_product_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare limit_value integer;
begin
  select product_limit into limit_value from public.store_plan_limits(new.store_id);
  if limit_value is null then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.store_id::text, 811));
  if (select count(*) from public.products where store_id = new.store_id) >= limit_value then
    raise exception 'plan_product_limit' using errcode = 'P0001', detail = limit_value::text;
  end if;
  return new;
end;
$$;
create trigger enforce_plan_product_limit before insert on public.products
  for each row execute function public.enforce_plan_product_limit();

create function public.enforce_plan_staff_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare limit_value integer; used integer;
begin
  -- Nested ifs: each table's column is only read by the trigger on that table.
  if tg_table_name = 'store_members' then
    if new.role <> 'staff' then return new; end if;
  else
    if new.status <> 'pending' then return new; end if;
  end if;
  select staff_limit into limit_value from public.store_plan_limits(new.store_id);
  if limit_value is null then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.store_id::text, 812));
  used := (select count(*) from public.store_members where store_id = new.store_id and role = 'staff');
  -- Inviting also counts invitations still waiting for an answer.
  if tg_table_name = 'store_staff_invitations' then
    used := used + (select count(*) from public.store_staff_invitations
      where store_id = new.store_id and status = 'pending' and expires_at > now());
  end if;
  if used >= limit_value then
    raise exception 'plan_staff_limit' using errcode = 'P0001', detail = limit_value::text;
  end if;
  return new;
end;
$$;
create trigger enforce_plan_staff_limit before insert on public.store_members
  for each row execute function public.enforce_plan_staff_limit();
create trigger enforce_plan_staff_limit before insert on public.store_staff_invitations
  for each row execute function public.enforce_plan_staff_limit();

create function public.enforce_plan_monthly_order_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare limit_value integer;
begin
  select monthly_order_limit into limit_value from public.store_plan_limits(new.store_id);
  if limit_value is null then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.store_id::text, 813));
  if public.store_month_order_count(new.store_id) >= limit_value then
    raise exception 'store_monthly_order_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger enforce_plan_monthly_order_limit before insert on public.orders
  for each row execute function public.enforce_plan_monthly_order_limit();

revoke all on function public.enforce_plan_product_limit(), public.enforce_plan_staff_limit(),
  public.enforce_plan_monthly_order_limit() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Usage for the store dashboard (members of the store only)
-- ---------------------------------------------------------------------------
create function public.store_plan_usage(target_store uuid)
returns table(plan_code text, product_limit integer, product_count integer, staff_limit integer, staff_count integer,
  monthly_order_limit integer, monthly_order_count integer)
language sql stable security definer set search_path = '' as $$
  select l.plan_code, l.product_limit,
    (select count(*)::integer from public.products where store_id = target_store),
    l.staff_limit,
    (select count(*)::integer from public.store_members where store_id = target_store and role = 'staff'),
    l.monthly_order_limit,
    public.store_month_order_count(target_store)
  from public.store_plan_limits(target_store) l
  where public.has_store_role(target_store);
$$;
revoke all on function public.store_plan_usage(uuid) from public, anon, authenticated;
grant execute on function public.store_plan_usage(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Invoices: plan name from the catalog; trials (0₫) are not invoiced
-- ---------------------------------------------------------------------------
-- Same as 202611240002 apart from the plan name and the trial check.
create or replace function public.admin_create_service_invoice(requested_payment uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.merchant_plan_payments%rowtype; result uuid; customer text;
begin
  if public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into p from public.merchant_plan_payments where id = requested_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
  select id into result from public.service_invoices where payment_id = p.id;
  if found then return result; end if;
  if p.is_trial then raise exception 'trial payments have no invoice' using errcode = '22023'; end if;
  if p.status not in ('pending', 'approved') or (p.upgrade_expires_at is not null and
    coalesce(p.paid_at, now()) >= p.upgrade_expires_at) then
    raise exception 'payment requires reconciliation' using errcode = '22023';
  end if;
  select coalesce(nullif(trim(display_name), ''), 'Tài khoản ' || p.user_id::text) into customer from public.profiles where id = p.user_id;
  insert into public.service_invoices(payment_id, customer_id, customer_name, plan_name, amount_vnd, issued_by, store_id, store_name)
  values (p.id, p.user_id, coalesce(customer, 'Tài khoản ' || p.user_id::text),
    coalesce((select sp.name from public.service_plans sp where sp.code = p.plan), p.plan),
    coalesce(p.upgrade_amount_vnd, p.amount_vnd), auth.uid(),
    (select id from public.stores where billing_owner_id = p.user_id),
    (select name from public.stores where billing_owner_id = p.user_id))
  returning id into result;
  return result;
end;
$$;

-- Same as 202611250001 apart from leaving out trials.
create or replace function public.admin_service_invoice_candidates(term text, requested_plan text)
returns table(id uuid, plan text, transfer_code text, amount_vnd integer, store_name text, store_slug text, customer_name text)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.plan, p.transfer_code, coalesce(p.upgrade_amount_vnd, p.amount_vnd), s.name, s.slug,
    coalesce(nullif(btrim(pr.display_name), ''), 'Tài khoản ' || p.user_id::text)
  from public.merchant_plan_payments p
  left join lateral public.admin_invoice_billing_store(p.user_id) s on true
  left join public.profiles pr on pr.id = p.user_id
  where public.is_platform_admin() and public.growdesk_session_is_active()
    and p.status in ('pending', 'approved') and not p.is_trial
    and (p.upgrade_expires_at is null or coalesce(p.paid_at, now()) < p.upgrade_expires_at)
    and not exists (select 1 from public.service_invoices i where i.payment_id = p.id)
    and (requested_plan is null or p.plan = requested_plan)
    and (coalesce(term, '') = '' or strpos(lower(concat_ws(' ', s.name, s.slug, pr.display_name, p.transfer_code)), lower(left(term, 80))) > 0)
  order by p.created_at desc, p.id limit 30;
$$;

commit;
