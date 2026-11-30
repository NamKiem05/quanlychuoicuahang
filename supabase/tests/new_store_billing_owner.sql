-- Run only on GrowDesk Test after 202611300010_new_store_billing_owner.sql; everything is rolled back.
-- Checks: a store created without a plan belongs to its creator's billing account, cannot take
-- orders and has no paid features; starting a trial opens orders and the trial plan's features.
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  plan_code text := 'plan-test-' || left(replace(gen_random_uuid()::text, '-', ''), 10);
  test_slug text := 'billing-test-' || left(replace(owner::text, '-', ''), 12);
  category uuid; store public.stores%rowtype;
begin
  insert into public.service_plans(code, name, price_vnd, billing_months, trial_days, features, status)
  values (plan_code, 'Plan test', 50000, 1, 7, array['promotions']::text[], 'active');
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  values(owner,'billing-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Billing test '||owner::text,test_slug,'food') returning id into category;

  -- 1. Create the store without any plan: the creator is the billing owner.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.create_store_with_merchant_plan('Billing test', test_slug, null, null, null, category);
  select * into strict store from public.stores where stores.slug = test_slug;
  if store.billing_owner_id is distinct from owner then raise exception 'billing owner: %', store.billing_owner_id; end if;

  -- 2. No plan: no orders, no paid features (a legacy null owner would allow both).
  if public.merchant_plan_allows_orders(store.id) then raise exception 'store without a plan may take orders'; end if;
  if public.store_plan_features(store.id) <> '{}'::text[] then raise exception 'features without a plan: %', public.store_plan_features(store.id); end if;

  -- 3. Starting the trial opens orders and the plan's features.
  perform public.request_merchant_plan(plan_code);
  if not public.merchant_plan_allows_orders(store.id) then raise exception 'trial did not allow orders'; end if;
  if public.store_plan_features(store.id) <> array['promotions']::text[] then raise exception 'trial features: %', public.store_plan_features(store.id); end if;
end; $$;
rollback;
