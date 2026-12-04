-- Run only on GrowDesk Test after 202612020009_payment_switch_and_plan_notifications.sql; rolled back.
-- Checks: a plan payment can be requested with only VNPay switched on, not with both channels off;
-- free time (trial) is not blocked by the switches; a platform notification can target any catalog
-- plan (not drafts) and reaches only the stores whose plan is in force.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('81000000-0000-4000-8000-000000000001', 'switch-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('81000000-0000-4000-8000-000000000002', 'switch-a@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('81000000-0000-4000-8000-000000000003', 'switch-b@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('81000000-0000-4000-8000-000000000004', 'switch-c@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into public.platform_admins (user_id) values ('81000000-0000-4000-8000-000000000001');
insert into public.service_plans (code, name, price_vnd, billing_months, trial_days, status) values
  ('switch-one', 'Switch one', 40000, 1, 0, 'active'),
  ('switch-two', 'Switch two', 60000, 1, 0, 'active'),
  ('switch-draft', 'Switch draft', 70000, 1, 0, 'draft');
update public.platform_notification_settings set in_app_enabled = true where id = true;

do $$
declare
  a uuid := '81000000-0000-4000-8000-000000000002';
  b uuid := '81000000-0000-4000-8000-000000000003';
  c uuid := '81000000-0000-4000-8000-000000000004';
  category uuid; store_a uuid; store_b uuid; code text; notice uuid; refused boolean;
begin
  -- 1. Only VNPay on: a payment request is accepted.
  update public.platform_payment_settings set sepay_enabled = false, vnpay_enabled = true where id = true;
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform public.request_merchant_plan('switch-one');
  if not exists (select 1 from public.merchant_plan_payments where user_id = a and status = 'pending') then raise exception '1: VNPay-only request refused'; end if;

  -- 2. Both off: refused.
  update public.platform_payment_settings set sepay_enabled = false, vnpay_enabled = false where id = true;
  perform set_config('request.jwt.claim.sub', b::text, true);
  refused := false;
  begin perform public.request_merchant_plan('switch-two'); exception when others then refused := sqlerrm = 'plan_payments_disabled'; end;
  if not refused then raise exception '2: request accepted with every channel off'; end if;

  -- 3. Free time is not a payment: a trial row is accepted with every channel off.
  insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months, status, paid_at, valid_from, valid_until, is_trial)
    values (c, 'switch-two', 0, 1, 'approved', now(), now(), now() + interval '14 days', true);

  -- 4. SePay on again: pay a's request; b buys switch-two. a has switch-one in force, c a trial of switch-two.
  update public.platform_payment_settings set sepay_enabled = true where id = true;
  select transfer_code into code from public.merchant_plan_payments where user_id = a and status = 'pending';
  if public.confirm_merchant_plan_transfer(code, 40000, 'SWITCH-SEPAY-1') <> 'activated' then raise exception '4: payment a'; end if;
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform public.request_merchant_plan('switch-two');
  select transfer_code into code from public.merchant_plan_payments where user_id = b and status = 'pending';
  if public.confirm_merchant_plan_transfer(code, 60000, 'SWITCH-SEPAY-2') <> 'activated' then raise exception '4: payment b'; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  insert into public.business_categories (name, slug, merchandise_mode) values ('Switch test', 'switch-test-category', 'food') returning id into category;
  insert into public.stores (created_by, name, slug, status, accepts_orders, business_category_id, billing_owner_id) values
    (a, 'Switch A', 'switch-test-a', 'active', true, category, a) returning id into store_a;
  insert into public.stores (created_by, name, slug, status, accepts_orders, business_category_id, billing_owner_id) values
    (b, 'Switch B', 'switch-test-b', 'active', true, category, b) returning id into store_b;
  insert into public.stores (created_by, name, slug, status, accepts_orders, business_category_id, billing_owner_id) values
    (c, 'Switch C', 'switch-test-c', 'active', true, category, c);

  -- 5. Notification to a catalog plan reaches only the stores with that plan in force (b, and c's trial).
  perform set_config('request.jwt.claims', '{"sub":"81000000-0000-4000-8000-000000000001"}', true);
  notice := public.admin_send_platform_notification('Tin cho gói hai', 'Nội dung thử', 'general', 'plan', null, 'switch-two');
  if (select target_plan from public.platform_notifications where id = notice) <> 'switch-two' then raise exception '5: target plan'; end if;
  if exists (select 1 from public.platform_notification_recipients where notification_id = notice and store_id = store_a)
    or not exists (select 1 from public.platform_notification_recipients where notification_id = notice and store_id = store_b)
    or (select count(*) from public.platform_notification_recipients r join public.stores s on s.id = r.store_id
        where r.notification_id = notice and s.slug like 'switch-test-%') <> 2 then
    raise exception '5: recipients';
  end if;

  -- 6. Draft or unknown plans are refused.
  refused := false;
  begin perform public.admin_send_platform_notification('Tin nháp', 'Nội dung', 'general', 'plan', null, 'switch-draft');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '6: draft plan targeted'; end if;
  refused := false;
  begin perform public.admin_send_platform_notification('Tin lạ', 'Nội dung', 'general', 'plan', null, 'no-such-plan');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '6: unknown plan targeted'; end if;
end $$;

select 'payment_switch_and_plan_notifications: all checks passed' as result;
rollback;
