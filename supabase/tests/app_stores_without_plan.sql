-- Run only on GrowDesk Test after 202612290001_app_stores_without_plan.sql; everything is rolled back.
-- Checks: a store whose plan ended is closed in every list of the app, stays listed, opens again with a new
-- plan without touching the owner's switch, and a store without a billing owner needs no plan.
begin;
do $$
declare
  owner uuid := gen_random_uuid(); category uuid; store uuid; dish uuid; ctx jsonb; n integer; opened boolean; who text;
  slug text := 'plan-test-' || left(replace(owner::text, '-', ''), 12);
  word text := 'zqx' || left(replace(owner::text, '-', ''), 8);
begin
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
    (owner,'plan-owner-'||owner::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}');
  insert into public.business_categories(name,slug,merchandise_mode) values('Plan '||owner::text,slug,'food') returning id into category;
  insert into public.stores(created_by,name,slug,status,accepts_orders,business_category_id)
    values(owner,'Quan '||word,slug,'active',true,category) returning id into store;
  update public.stores set location = extensions.st_setsrid(extensions.st_makepoint(100.5, 5.5), 4326)::extensions.geography where id = store;
  insert into public.products(store_id,name,slug,price_vnd,sale_price_vnd,stock_quantity,status)
    values(store,'Mon '||word,'mon',50000,40000,50,'active') returning id into dish;
  ctx := public.homepage_context(5.5, 100.5, null);

  -- 1 no billing owner: exempt. 2 billing owner without a plan. 3 running plan. 4 plan ended. 5 switch off with a plan.
  for n in 1..5 loop
    if n = 2 then update public.stores set billing_owner_id = owner where id = store; end if;
    if n = 3 then
      insert into public.merchant_plan_payments(user_id,plan,amount_vnd,status,paid_at,sepay_transaction_id,valid_from,valid_until,period_months)
        select owner, sp.code, greatest(sp.price_vnd, 1), 'approved', now(), 'test-'||owner::text, now() - interval '1 day', now() + interval '1 day', 1
        from public.service_plans sp where sp.code = 'basic';
    end if;
    if n = 4 then update public.merchant_plan_payments set valid_until = now() - interval '1 minute' where user_id = owner; end if;
    if n = 5 then
      update public.merchant_plan_payments set valid_until = now() + interval '1 day' where user_id = owner;
      if (select accepts_orders from public.stores where id = store) is not true then raise exception '5: the switch changed'; end if;
      update public.stores set accepts_orders = false where id = store;
    end if;
    opened := n in (1, 3);
    foreach who in array array['anon', 'authenticated'] loop
      execute format('set local role %I', who);
      if (select count(*) from public.stores_without_plan(array[store, gen_random_uuid()])) <> (case when n in (2, 4) then 1 else 0 end) then raise exception '% %: stores_without_plan', n, who; end if;
      if (select count(*) from public.get_nearby_stores_page(5.5, 100.5, 5000, 10, 0) x where x.store_id = store) <> 1 then raise exception '% %: no longer listed', n, who; end if;
      if (select count(*) from public.search_menu_ranked(word) x where x.store_id = store) <> 2 then raise exception '% %: search', n, who; end if;
      if (select count(*) from public.get_nearby_deals(5.5, 100.5, 5000, 10) x where x.store_id = store) <> opened::integer then raise exception '% %: deals', n, who; end if;
      reset role;
    end loop;
    if (select x.store_open from public.homepage_store_candidates(ctx, 5000) x where x.store_id = store) is distinct from opened then raise exception '%: home stores', n; end if;
    if (select x.store_open from public.homepage_product_candidates(ctx, 5000, false) x where x.store_id = store) is distinct from opened then raise exception '%: home dishes', n; end if;
    if (select count(*) from public.homepage_product_candidates(ctx, 5000, true) x where x.store_id = store) <> opened::integer then raise exception '%: open dishes only', n; end if;
    if (select x.available from public.homepage_products_by_ids(array[dish], ctx) x) is distinct from opened then raise exception '%: picked dishes', n; end if;
    if public.homepage_stores_by_ids(array[store], ctx, null) is null then raise exception '%: picked stores', n; end if;
  end loop;
  if (select count(*) from public.stores_without_plan(null)) <> 0 then raise exception 'null list'; end if;
  -- One rule in two places: the batch answer equals merchant_plan_allows_orders for every store.
  if exists (select 1 from public.stores s where public.merchant_plan_allows_orders(s.id)
    = (s.id in (select w.store_id from public.stores_without_plan(array(select x.id from public.stores x)) w))) then raise exception 'rules differ'; end if;
end $$;
rollback;
select 'app_stores_without_plan ok' as result;
