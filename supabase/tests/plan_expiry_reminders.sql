-- Run only on GrowDesk Test after 202612010001_plan_expiry_reminders.sql and 202612010002_plan_expiry_reminder_errors.sql; everything is rolled back.
-- Checks: one notice per stage (3 days, 1 day, expired), no repeat on the next run, and renewing
-- (a later period end) starts the reminders again.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  plan_code text := 'plan-test-' || left(replace(gen_random_uuid()::text, '-', ''), 10);
  test_slug text := 'expiry-test-' || left(replace(owner::text, '-', ''), 12);
  category uuid; store uuid; payment uuid;
  notices integer;
begin
  insert into public.service_plans(code, name, price_vnd, billing_months, trial_days, status)
  values (plan_code, 'Plan test', 50000, 1, 7, 'active');
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  values(owner,'expiry-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Expiry test '||owner::text,test_slug,'food') returning id into category;
  insert into public.stores(created_by,billing_owner_id,name,slug,status,accepts_orders,business_category_id)
  values(owner,owner,'Expiry test',test_slug,'active',true,category) returning id into store;
  insert into public.store_members(store_id,user_id,role) values(store,owner,'owner') on conflict do nothing;

  -- A 7-day trial: nothing yet.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.request_merchant_plan(plan_code);
  perform set_config('request.jwt.claim.sub', '', true);
  select id into strict payment from public.merchant_plan_payments where user_id = owner and is_trial;
  perform public.send_plan_expiry_reminders();
  select count(*) into notices from public.platform_notification_recipients where store_id = store;
  if notices <> 0 then raise exception 'notice sent 7 days before the end: %', notices; end if;

  -- 2 days left: "3d" once, not again on the next run.
  update public.merchant_plan_payments set valid_until = now() + interval '2 days' where id = payment;
  perform public.send_plan_expiry_reminders();
  perform public.send_plan_expiry_reminders();
  select count(*) into notices from public.platform_notification_recipients where store_id = store;
  if notices <> 1 then raise exception '3-day stage: % notices; reminders: %', notices, (select string_agg(stage || '=' || coalesce(last_error, 'ok'), '; ') from public.plan_expiry_reminders where user_id = owner); end if;
  if not exists (select 1 from public.platform_notifications n join public.platform_notification_recipients r on r.notification_id = n.id
    where r.store_id = store and n.category = 'expiry' and n.title like 'Thời gian dùng thử%' and n.created_by is null) then
    raise exception 'trial notice not found';
  end if;

  -- 12 hours left: "1d".
  update public.merchant_plan_payments set valid_until = now() + interval '12 hours' where id = payment;
  perform public.send_plan_expiry_reminders();
  select count(*) into notices from public.platform_notification_recipients where store_id = store;
  if notices <> 2 then raise exception '1-day stage: % notices; reminders: %', notices, (select string_agg(stage || '=' || coalesce(last_error, 'ok'), '; ') from public.plan_expiry_reminders where user_id = owner); end if;

  -- Ended an hour ago: "expired".
  update public.merchant_plan_payments set valid_until = now() - interval '1 hour' where id = payment;
  perform public.send_plan_expiry_reminders();
  perform public.send_plan_expiry_reminders();
  select count(*) into notices from public.platform_notification_recipients where store_id = store;
  if notices <> 3 then raise exception 'expired stage: % notices; reminders: %', notices, (select string_agg(stage || '=' || coalesce(last_error, 'ok'), '; ') from public.plan_expiry_reminders where user_id = owner); end if;

  -- A new period end (renewal) starts the reminders again. now() is fixed inside the transaction,
  -- so the new end must differ from the "2 days" end used above.
  update public.merchant_plan_payments set valid_until = now() + interval '2 days 1 hour' where id = payment;
  perform public.send_plan_expiry_reminders();
  select count(*) into notices from public.platform_notification_recipients where store_id = store;
  if notices <> 4 then raise exception 'after renewal: % notices; reminders: %', notices, (select string_agg(stage || '=' || coalesce(last_error, 'ok'), '; ') from public.plan_expiry_reminders where user_id = owner); end if;
end; $$;
rollback;
