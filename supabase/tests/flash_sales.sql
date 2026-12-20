-- Run as postgres on a disposable Supabase test database. No persistent fixtures.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  buyer uuid := gen_random_uuid();
  shop uuid;
  slug_value text := 'flash-' || owner_id::text;
  dish uuid;
  campaign_id uuid;
  slot_id uuid;
  deal uuid;
  lines jsonb;
  result jsonb;
  placed uuid;
begin
  if has_function_privilege('anon','public.create_flash_order(text,text,text,text,jsonb,text,text,text,double precision,double precision,text,text)','execute')
     or has_table_privilege('authenticated','public.flash_redemptions','select')
     or has_table_privilege('authenticated','public.flash_items','update')
     or not has_function_privilege('anon','public.flash_list(text,uuid)','execute') then
    raise exception 'Unexpected Flash Sale grants';
  end if;

  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  select u,u::text||'@example.invalid',now(),'{"created_by_platform_admin":true}','{}'
  from unnest(array[owner_id,buyer]) u;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  insert into public.stores(created_by,name,slug,status,accepts_orders)
    values(owner_id,'Flash test',slug_value,'active',true) returning id into shop;
  insert into public.store_members(store_id,user_id,role) values(shop,owner_id,'owner');
  insert into public.products(store_id,name,slug,price_vnd,status,stock_quantity)
    values(shop,'Test dish','flash-dish',20000,'active',10) returning id into dish;
  insert into public.flash_campaigns(title,min_discount,max_products,per_customer,auto_approve)
    values('Test',20,2,1,true) returning id into campaign_id;
  insert into public.flash_slots(campaign,starts_at,ends_at)
    values(campaign_id,now()-interval '1 hour',now()+interval '1 hour') returning id into slot_id;
  insert into public.flash_items(slot,store_id,product_id,price,quota,state)
    values(slot_id,shop,dish,10000,2,'approved') returning id into deal;
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  lines:=jsonb_build_array(jsonb_build_object('product_id',dish,'quantity',1,'flash_item_id',deal,'flash_unit_vnd',10000));
  begin
    perform public.create_guest_order(slug_value,'Test','0901234567','',lines);
    raise exception 'Regular order accepted flash marker';
  exception when raise_exception then
    if sqlerrm <> 'flash price changed' then raise; end if;
  end;
  result:=public.create_flash_order(slug_value,'Test','0901234567','',lines,'cash_on_pickup','pickup','',null,null,'','');
  select id into strict placed from public.orders where public_code=result->>'public_code' and customer_user_id=buyer and total_vnd=10000;
  if not exists(select 1 from public.order_items where order_id=placed and unit_price_snapshot_vnd=10000)
    then raise exception 'Incorrect price snapshot'; end if;
  begin
    perform public.create_flash_order(slug_value,'Test','0901234567','',lines,'cash_on_pickup','pickup','',null,null,'','');
    raise exception 'Limit bypassed';
  exception when raise_exception then
    if sqlerrm <> 'flash customer limit' then raise; end if;
  end;
  update public.orders set status='cancelled' where id=placed;
  if not exists(select 1 from public.flash_redemptions where order_id=placed and released_at is not null)
    then raise exception 'Missing release'; end if;
  update public.flash_slots set ends_at=now() where id=slot_id;
  begin
    perform public.create_flash_order(slug_value,'Test','0901234567','',lines,'cash_on_pickup','pickup','',null,null,'','');
    raise exception 'Expired slot accepted';
  exception when raise_exception then
    if sqlerrm <> 'flash unavailable' then raise; end if;
  end;
end $$;
rollback;
