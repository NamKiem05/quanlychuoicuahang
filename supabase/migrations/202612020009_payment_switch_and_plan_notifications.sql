-- Run after 202612020007_plan_payment_reconciliation.sql (it keeps that migration's admin-grant rule).
--
-- 1. Plan payment switches. enforce_plan_payment_enabled (202611180022) refused every new plan
--    payment row unless the SePay switch was on: with SePay off and VNPay on, the admin page said
--    merchants could pay by VNPay, but no payment (nor a free trial) could be created. Now a new row
--    is accepted when SePay or VNPay is switched on. Free time (trials, admin grants) does not depend
--    on the payment channels. The app still decides which channels are actually configured
--    (merchantPlanPaymentMethods); this trigger is the database-side switch.
-- 2. Platform notifications to a plan. Sending to the stores of one plan only accepted 'basic' and
--    'plus' (table check and admin_send_platform_notification), so plans created in the catalog since
--    202611300007 could not be targeted, and a store's plan was taken from its latest expiry instead
--    of the plan in force. Now any catalog plan (not draft) can be targeted, and recipients are the
--    stores whose billing owner has that plan in force (merchant_current_plan).
begin;

create or replace function public.enforce_plan_payment_enabled() returns trigger
language plpgsql security definer set search_path = '' as $$
declare settings record;
begin
  if new.is_admin_grant or new.is_trial then return new; end if;
  select sepay_enabled, vnpay_enabled into settings from public.platform_payment_settings where id = true for share;
  if not found or not (settings.sepay_enabled or settings.vnpay_enabled) then
    raise exception 'plan_payments_disabled' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

do $$
declare constraint_name text;
begin
  -- The inline check on target_plan (declared without a name in 202611180011).
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.platform_notifications'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%target_plan%basic%'
  loop
    execute format('alter table public.platform_notifications drop constraint %I', constraint_name);
  end loop;
end $$;
alter table public.platform_notifications
  add constraint platform_notifications_target_plan_check check (target_plan is null or target_plan ~ '^[a-z0-9][a-z0-9-]{1,39}$');

-- Same as 202611180011 apart from the plan audience.
create or replace function public.admin_send_platform_notification(notice_title text, notice_body text, notice_category text, audience_kind text, store_target uuid, plan_target text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid; recipient_count integer;
begin
  if public.is_platform_admin() is not true then raise exception 'not authorized' using errcode = '42501'; end if;
  if char_length(trim(coalesce(notice_title,''))) not between 3 and 160 or char_length(trim(coalesce(notice_body,''))) not between 1 and 4000
    or notice_category not in ('general','maintenance','feature','payment','expiry') or audience_kind not in ('all','store','plan')
    or (audience_kind = 'store' and store_target is null)
    or (audience_kind = 'plan' and not exists (select 1 from public.service_plans sp where sp.code = plan_target and sp.status <> 'draft')) then
    raise exception 'invalid notification' using errcode = '22023';
  end if;
  insert into public.platform_notifications(title, body, category, audience, target_store_id, target_plan, created_by)
    values(trim(notice_title), trim(notice_body), notice_category, audience_kind, case when audience_kind = 'store' then store_target end,
      case when audience_kind = 'plan' then plan_target end, auth.uid()) returning id into result;
  insert into public.platform_notification_recipients(notification_id, store_id)
    select result, s.id from public.stores s
    where audience_kind = 'all' or (audience_kind = 'store' and s.id = store_target)
      or (audience_kind = 'plan' and s.billing_owner_id is not null and public.merchant_current_plan(s.billing_owner_id) = plan_target);
  get diagnostics recipient_count = row_count;
  if recipient_count = 0 then raise exception 'no matching stores' using errcode = 'P0002'; end if;
  return result;
end; $$;

notify pgrst, 'reload schema';
commit;
