-- Test database only. No fixtures persist.
begin;
do $test$
declare
 owner_id uuid:=gen_random_uuid();
 buyer uuid:=gen_random_uuid();
 shop uuid; other_shop uuid; foreign_offer uuid;
 dish uuid;
 slug_value text:='loyalty-'||owner_id;
 lines jsonb;
 oid uuid;
 offer uuid;
 code_value text;
 result jsonb;
begin
 if has_function_privilege('anon','public.loyalty_wallet(uuid)','execute')
 or has_table_privilege('authenticated','public.loyalty_credits','update')
 or has_table_privilege('authenticated','public.loyalty_vouchers','select') then raise exception 'Invalid grants'; end if;
 insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
 select u,u::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}' from unnest(array[owner_id,buyer]) u;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 insert into public.stores(created_by,name,slug,status,accepts_orders)
 values(owner_id,'Loyalty test',slug_value,'active',true) returning id into shop;
 insert into public.store_members(store_id,user_id,role) values(shop,owner_id,'owner');
 insert into public.products(store_id,name,slug,price_vnd,status,stock_quantity)
 values(shop,'Test','loyalty-dish',500000,'active',10) returning id into dish;
 if to_regprocedure('public.service_wallet(uuid)') is not null or to_regprocedure('public.settlement_action(text,jsonb)') is not null
 or to_regprocedure('public.pay_plan_from_wallet(uuid,text,text,bigint)') is not null then raise exception 'wallet still live'; end if;
 perform public.loyalty_manage('rules',jsonb_build_object('shop',shop,'unit',20000,'days',90,'enabled',true));
 perform public.loyalty_manage('add',jsonb_build_object('shop',shop,'amount',10000,'cost',25));
 select r.id into strict offer from public.loyalty_rewards r where r.shop=(select p.store_id from public.products p where p.id=dish);
 insert into public.stores(created_by,name,slug,status,accepts_orders) values(buyer,'Other','other-'||buyer,'active',true) returning id into other_shop;
 insert into public.loyalty_rewards(shop,cost,amount) values(other_shop,25,10000) returning id into foreign_offer;
 begin
   perform public.loyalty_manage('toggle',jsonb_build_object('shop',shop,'id',foreign_offer,'active',false));
   raise exception 'cross-store edit';
 exception when raise_exception then if sqlerrm<>'invalid reward' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',buyer::text,true);
 lines:=jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1));
 result:=public.create_guest_order_with_promotion(slug_value,'Test','0901234567','',lines,'cash_on_pickup','pickup','',null,null,'','');
 select id into strict oid from public.orders where public_code=result->>'public_code' and customer_user_id=buyer;
 if public.loyalty_balance(buyer,shop)<>0 then raise exception 'pending credit'; end if;
 -- Cash orders automatically become paid on completion.
 update public.orders set status='completed' where id=oid;
 update public.orders set payment_status='paid' where id=oid;
 update public.orders set payment_status='paid' where id=oid;
 if public.loyalty_balance(buyer,shop)<>25 then raise exception 'earned balance'; end if;
 if not exists(select 1 from public.loyalty_credits where order_id=oid and expires_at=earned_at+interval '90 days') then raise exception 'expiry'; end if;
 begin
   perform public.loyalty_redeem(shop,foreign_offer,'wrong-store');
   raise exception 'foreign reward used';
 exception when raise_exception then if sqlerrm<>'reward unavailable' then raise; end if; end;
 code_value:=public.loyalty_redeem(shop,offer,'request-1');
 if code_value<>public.loyalty_redeem(shop,offer,'request-1') or public.loyalty_balance(buyer,shop)<>0 then raise exception 'duplicate'; end if;
 perform public.loyalty_wallet(shop);
 result:=public.create_reward_order(slug_value,'Test','0901234567','',lines,'cash_on_pickup','pickup','',null,null,'',code_value);
 if (result->>'total_vnd')::bigint<>490000 then raise exception 'incorrect discount'; end if;
 update public.orders set status='cancelled' where public_code=result->>'public_code';
 if not exists(select 1 from public.loyalty_vouchers where code=code_value and used_order is null) then raise exception 'missing voucher'; end if;
end $test$;
-- Verify the existing direct payment path independently of store points.
do $direct$
declare merchant uuid:=gen_random_uuid(); payment text;
begin
 insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
 values(merchant,merchant::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
 insert into public.service_plans(code,name,price_vnd,billing_months,trial_days,status)
 values('direct-test-plan','Direct test',40000,1,0,'active');
 perform set_config('request.jwt.claim.sub',merchant::text,true);
 perform public.request_merchant_plan('direct-test-plan');
 select transfer_code into strict payment from public.merchant_plan_payments where user_id=merchant and status='pending';
 if public.confirm_merchant_plan_transfer(payment,40000,'TEST-'||merchant) is distinct from 'activated' then raise exception 'direct transfer confirmation'; end if;
 if public.merchant_current_plan(merchant) is distinct from 'direct-test-plan' then raise exception 'direct activation'; end if;
end $direct$;
rollback;
