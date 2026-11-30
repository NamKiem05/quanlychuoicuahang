-- Run only on GrowDesk Test after 202611300008_service_plan_limits_trials.sql; everything is rolled back.
-- Checks: one free trial per account, paying during a trial starts after it, and the product,
-- staff and monthly order limits of the current plan (rejected orders do not count).
begin;
do $$
declare
  owner uuid := gen_random_uuid();
  staff_one uuid := gen_random_uuid();
  staff_two uuid := gen_random_uuid();
  plan_code text := 'plan-test-' || left(replace(gen_random_uuid()::text, '-', ''), 10);
  category uuid; store uuid; dish uuid; first_order uuid;
  slug text := 'limit-test-' || owner::text;
  pay public.merchant_plan_payments%rowtype;
  result jsonb; refused boolean; usage record;
begin
  insert into public.service_plans(code, name, price_vnd, billing_months, trial_days, product_limit, staff_limit, monthly_order_limit, status)
  values (plan_code, 'Plan test', 50000, 1, 7, 2, 1, 2, 'active');
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  values(owner,'limit-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
        (staff_one,'limit-'||staff_one::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'),
        (staff_two,'limit-'||staff_two::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');

  -- 1. First request of a plan with trial days: approved at once, 0₫, marked as trial, 7 days.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform public.request_merchant_plan(plan_code);
  select * into strict pay from public.merchant_plan_payments where user_id = owner and is_trial;
  if pay.status <> 'approved' or pay.amount_vnd <> 0 or pay.valid_until < now() + interval '6 days' or pay.valid_until > now() + interval '8 days' then
    raise exception 'trial row: status %, amount %, until %', pay.status, pay.amount_vnd, pay.valid_until;
  end if;
  if public.merchant_current_plan(owner) <> plan_code then raise exception 'trial plan is not current'; end if;
  if (select available from public.my_merchant_trial()) then raise exception 'a second trial is still offered'; end if;

  -- 2. Asking again is a normal paid purchase that starts when the trial ends.
  perform public.request_merchant_plan(plan_code);
  select * into strict pay from public.merchant_plan_payments where user_id = owner and status = 'pending';
  if pay.is_trial or pay.amount_vnd <> 50000 or pay.upgrade_amount_vnd is not null then raise exception 'paid purchase during trial: %', pay; end if;
  if public.confirm_merchant_plan_transfer(pay.transfer_code, 50000, 'limit-test-' || owner::text) <> 'activated' then raise exception 'paid period not activated'; end if;
  select * into strict pay from public.merchant_plan_payments where id = pay.id;
  if pay.valid_from < now() + interval '6 days' then raise exception 'paid period starts before the trial ends: %', pay.valid_from; end if;

  insert into public.business_categories(name,slug,merchandise_mode) values('Limit test '||owner::text,slug,'food') returning id into category;
  insert into public.stores(created_by,billing_owner_id,name,slug,status,accepts_orders,business_category_id)
  values(owner,owner,'Limit test',slug,'active',true,category) returning id into store;
  insert into public.store_members(store_id,user_id,role) values(store,owner,'owner') on conflict do nothing;

  -- 3. Products: two allowed, the third refused.
  insert into public.products(store_id,name,slug,price_vnd,status) values(store,'Món 1','mon-1',30000,'active') returning id into dish;
  insert into public.products(store_id,name,slug,price_vnd,status) values(store,'Món 2','mon-2',30000,'active');
  refused := false;
  begin insert into public.products(store_id,name,slug,price_vnd,status) values(store,'Món 3','mon-3',30000,'active');
  exception when others then refused := sqlerrm = 'plan_product_limit'; end;
  if not refused then raise exception 'third product was accepted with product_limit 2'; end if;

  -- 4. Staff: one member allowed; then neither a second member nor a new invitation.
  insert into public.store_members(store_id,user_id,role) values(store,staff_one,'staff');
  refused := false;
  begin insert into public.store_members(store_id,user_id,role) values(store,staff_two,'staff');
  exception when others then refused := sqlerrm = 'plan_staff_limit'; end;
  if not refused then raise exception 'second staff member was accepted with staff_limit 1'; end if;
  refused := false;
  begin insert into public.store_staff_invitations(store_id,email,invited_by) values(store,'invite-'||owner::text||'@example.invalid',owner);
  exception when others then refused := sqlerrm = 'plan_staff_limit'; end;
  if not refused then raise exception 'invitation was accepted with the staff limit reached'; end if;

  -- 5. Orders: two this month, the third refused; a rejected order frees its slot.
  perform set_config('request.jwt.claim.sub', '', true);
  result := public.create_guest_order(slug,'Test','0900000007','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1)));
  select id into strict first_order from public.orders where public_code = result->>'public_code';
  perform public.create_guest_order(slug,'Test','0900000008','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1)));
  refused := false;
  begin perform public.create_guest_order(slug,'Test','0900000009','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1)));
  exception when others then refused := sqlerrm = 'store_monthly_order_limit'; end;
  if not refused then raise exception 'third order was accepted with monthly_order_limit 2'; end if;
  update public.orders set status = 'rejected' where id = first_order;
  perform public.create_guest_order(slug,'Test','0900000010','',jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1)));

  -- 6. Usage seen by the owner.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  select * into strict usage from public.store_plan_usage(store);
  if usage.product_count <> 2 or usage.staff_count <> 1 or usage.monthly_order_count <> 2 or usage.product_limit <> 2 then
    raise exception 'usage: %', usage;
  end if;
end; $$;
rollback;
