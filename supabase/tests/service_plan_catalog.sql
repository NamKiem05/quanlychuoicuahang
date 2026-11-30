-- Run only on GrowDesk Test after 202611300007_service_plan_catalog.sql; everything is rolled back
-- (including the price change and retirement used by the test).
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  category uuid; store uuid;
  slug text := 'plan-test-' || owner::text;
  pay public.merchant_plan_payments%rowtype;
  result text; refused boolean; status record;
begin
  -- 1. The two existing plans are in the catalog with their old prices.
  if (select price_vnd from public.service_plans where code = 'basic') <> 49000
     or (select price_vnd from public.service_plans where code = 'plus') <> 99000 then
    raise exception 'basic/plus were not seeded with their current prices';
  end if;

  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  values(owner,'plan-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
        (other,'plan-'||other::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Plan test '||owner::text,slug,'food') returning id into category;
  insert into public.stores(created_by,billing_owner_id,name,slug,status,accepts_orders,business_category_id)
  values(owner,owner,'Plan test',slug,'active',true,category) returning id into store;
  insert into public.store_members(store_id,user_id,role) values(store,owner,'owner') on conflict do nothing;

  -- 2. Buying snapshots the price; a later price change does not touch the pending payment.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.request_merchant_plan('basic');
  select * into strict pay from public.merchant_plan_payments where user_id = owner and status = 'pending';
  if pay.amount_vnd <> 49000 or pay.period_months <> 1 then raise exception 'pending basic payment: % for % months', pay.amount_vnd, pay.period_months; end if;
  update public.service_plans set price_vnd = 59000 where code = 'basic';

  -- 3. The transfer must match the snapshot, not the new catalog price.
  result := public.confirm_merchant_plan_transfer(pay.transfer_code, 59000, 'plan-test-1-' || owner::text);
  if result <> 'amount_mismatch' then raise exception 'new catalog price was accepted for an old payment: %', result; end if;
  result := public.confirm_merchant_plan_transfer(pay.transfer_code, 49000, 'plan-test-2-' || owner::text);
  if result <> 'activated' then raise exception 'basic payment not activated: %', result; end if;
  if public.merchant_current_plan(owner) <> 'basic' then raise exception 'current plan is not basic'; end if;
  if cardinality(public.store_plan_features(store)) <> 0 then raise exception 'basic plan unlocked paid features'; end if;

  -- 4. Upgrading to a pricier plan: pay the monthly difference for the time left, keep the end date.
  perform public.request_merchant_plan('plus');
  select * into strict pay from public.merchant_plan_payments where user_id = owner and status = 'pending';
  if pay.plan <> 'plus' or pay.upgrade_amount_vnd not between 48000 and 50000 then
    raise exception 'upgrade quote: plan %, amount %', pay.plan, pay.upgrade_amount_vnd;
  end if;
  result := public.confirm_merchant_plan_transfer(pay.transfer_code, pay.upgrade_amount_vnd, 'plan-test-3-' || owner::text);
  if result <> 'activated' then raise exception 'upgrade not activated: %', result; end if;
  if public.merchant_current_plan(owner) <> 'plus' or not public.merchant_plan_has_feature(store, 'promotions') then
    raise exception 'upgrade did not unlock plus features';
  end if;

  -- 5. A cheaper plan is bought for the next period: plus stays in force until it ends.
  perform public.request_merchant_plan('basic');
  select * into strict pay from public.merchant_plan_payments where user_id = owner and status = 'pending';
  if pay.amount_vnd <> 59000 or pay.upgrade_amount_vnd is not null then raise exception 'next-period basic: % / %', pay.amount_vnd, pay.upgrade_amount_vnd; end if;
  result := public.confirm_merchant_plan_transfer(pay.transfer_code, 59000, 'plan-test-4-' || owner::text);
  if result <> 'activated' then raise exception 'next-period basic not activated: %', result; end if;
  if public.merchant_current_plan(owner) <> 'plus' then raise exception 'cheaper renewal replaced the current plan immediately'; end if;
  select * into strict status from public.my_merchant_plan_status();
  if status.next_plan <> 'basic' or status.next_from is null or status.access_until <= status.current_until then
    raise exception 'plan status does not show the next period: %', status;
  end if;

  -- 6. A retired plan cannot be bought.
  update public.service_plans set status = 'retired' where code = 'plus';
  perform set_config('request.jwt.claim.sub', other::text, true);
  refused := false;
  begin perform public.request_merchant_plan('plus'); exception when others then refused := sqlerrm like '%invalid_plan%'; end;
  if not refused then raise exception 'retired plan was sold'; end if;

  -- 7. Safety: a plan on sale needs a real price; a plan with payments cannot be deleted.
  refused := false;
  begin
    insert into public.service_plans(code,name,price_vnd,status) values ('plan-test-free','Free test',0,'active');
  exception when check_violation then refused := true; end;
  if not refused then raise exception 'plan on sale with price 0 was accepted'; end if;
  refused := false;
  begin delete from public.service_plans where code = 'basic'; exception when foreign_key_violation then refused := true; end;
  if not refused then raise exception 'plan with payments was deleted'; end if;
end; $$;
rollback;
