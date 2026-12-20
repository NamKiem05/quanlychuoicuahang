begin;
-- Retain all past deposits, payouts, payment evidence and audit rows, without operational endpoints.
drop function public.pay_plan_from_wallet(uuid,text,text,bigint);
drop function public.service_topup_action(text,uuid,jsonb);
drop function public.service_wallet(uuid);
drop function public.settlement_action(text,jsonb);
drop function public.settlement_view(uuid);
drop trigger settlement_issue on public.loyalty_vouchers;
drop function public.settlement_issue();
update public.settlement_funds set enabled=false where enabled;
-- Keep the reconciliation trigger for previously issued sponsored vouchers only.
-- No new sponsorship rows can be created by the application.

alter table public.loyalty_stores
 add column unit_vnd integer not null default 10000 check(unit_vnd between 1000 and 10000000),
 add column days integer not null default 365 check(days between 1 and 3650);
update public.loyalty_stores s set unit_vnd=r.unit_vnd,days=r.days from public.loyalty_rules r where r.singleton;
alter table public.loyalty_rewards
 drop constraint loyalty_rewards_cost_amount_key,
 add column shop uuid references public.stores on delete cascade,
 add constraint loyalty_reward_store_unique unique(shop,cost,amount);
-- Retain original reward IDs for issued vouchers. Give enrolled stores independent copies.
insert into public.loyalty_rewards(shop,cost,amount,active)
 select s.store_id,r.cost,r.amount,r.active from public.loyalty_stores s cross join public.loyalty_rewards r where r.shop is null;
update public.loyalty_rewards set active=false where shop is null;

create or replace function public.loyalty_manage(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare shop_id uuid:=(payload->>'shop')::uuid;
begin
 if auth.uid() is null or shop_id is null or public.has_store_role(shop_id,array['owner']::public.store_member_role[]) is not true
 then raise exception 'forbidden'; end if;
 if action is distinct from 'store' then
   if public.merchant_plan_has_feature(shop_id,'promotions') is not true then raise exception 'forbidden'; end if;
   insert into public.loyalty_stores(store_id,enabled) values(shop_id,false) on conflict(store_id) do nothing;
   perform store_id from public.loyalty_stores where store_id=shop_id for update;
   if action='rules' then
     update public.loyalty_stores set unit_vnd=(payload->>'unit')::int,days=(payload->>'days')::int,
      enabled=(payload->>'enabled')::boolean,changed_at=now() where store_id=shop_id;
   elsif action='add' then
     insert into public.loyalty_rewards(shop,cost,amount) values(shop_id,(payload->>'cost')::int,(payload->>'amount')::int);
   elsif action='toggle' then
     update public.loyalty_rewards set active=(payload->>'active')::boolean where id=(payload->>'id')::uuid and shop=shop_id;
     if not found then raise exception 'invalid reward'; end if;
   else raise exception 'invalid action'; end if;
 end if;
 return jsonb_build_object(
 'enabled',exists(select 1 from public.loyalty_stores where store_id=shop_id and enabled),
 'rules',coalesce((select jsonb_build_object('unit_vnd',unit_vnd,'days',days) from public.loyalty_stores where store_id=shop_id),
   '{"unit_vnd":10000,"days":365}'::jsonb),
 'rewards',coalesce((select jsonb_agg(to_jsonb(r) order by cost) from public.loyalty_rewards r where r.shop=shop_id),'[]'::jsonb),
 'earned',(select coalesce(sum(points),0) from public.loyalty_credits where shop=shop_id and reversed_at is null),
 'spent',(select coalesce(sum(cost),0) from public.loyalty_vouchers where shop=shop_id),
 'issued',(select count(*) from public.loyalty_vouchers where shop=shop_id),
 'used',(select count(*) from public.loyalty_vouchers where shop=shop_id and used_order is not null));
end $$;

create or replace function public.loyalty_transition() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 rule public.loyalty_stores;
 earned bigint;
begin
 if new.customer_user_id is null then return new; end if;
 if new.status in ('cancelled','rejected') then
   update public.loyalty_vouchers set used_order=null where used_order=new.id;
 end if;
 if new.status='completed' and new.payment_status='paid' then
   if old.status='completed' and old.payment_status='paid' then return new; end if;
   if not exists(select 1 from public.loyalty_stores where store_id=new.store_id and enabled) then return new; end if;
   select * into rule from public.loyalty_stores where store_id=new.store_id and enabled;
   if not found then return new; end if;
   earned:=(new.subtotal_vnd-new.discount_vnd)/rule.unit_vnd;
   if earned>0 then
     insert into public.loyalty_credits(order_id,buyer,shop,points,expires_at)
     values(new.id,new.customer_user_id,new.store_id,earned,now()+make_interval(days=>rule.days))
     on conflict(order_id) do update set reversed_at=null;
   end if;
 elsif old.status='completed' and old.payment_status='paid' then
   update public.loyalty_credits set reversed_at=now() where order_id=new.id and reversed_at is null;
 end if;
 return new;
end $$;
create or replace function public.loyalty_redeem(p_shop uuid,p_reward uuid,p_request text) returns text
language plpgsql security definer set search_path='' as $$
declare
 customer uuid:=auth.uid();
 offer public.loyalty_rewards;
 voucher text;
 lot record;
 needed bigint;
 take bigint;
begin
 if customer is null then raise exception 'login required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(customer::text,0));
 select code into voucher from public.loyalty_vouchers where buyer=customer and request_key=p_request and shop=p_shop and reward=p_reward;
 if found then return voucher; end if;
 select * into offer from public.loyalty_rewards where id=p_reward and shop=p_shop and active for share;
 if not found or not exists(select 1 from public.stores where id=p_shop and status='active') then raise exception 'reward unavailable'; end if;
 perform order_id from public.loyalty_credits where buyer=customer and shop=p_shop order by order_id for update;
 if public.loyalty_balance(customer,p_shop)<offer.cost then raise exception 'insufficient points'; end if;
 needed:=offer.cost;
 for lot in select order_id,points-spent available from public.loyalty_credits
   where buyer=customer and shop=p_shop and reversed_at is null and expires_at>now() and points>spent
   order by expires_at,order_id loop
   take:=least(lot.available,needed);
   update public.loyalty_credits set spent=spent+take where order_id=lot.order_id;
   needed:=needed-take;
   exit when needed=0;
 end loop;
 if needed<>0 then raise exception 'insufficient points'; end if;
 insert into public.loyalty_vouchers(buyer,shop,reward,cost,amount,request_key)
 values(customer,p_shop,p_reward,offer.cost,offer.amount,p_request) returning code into voucher;
 return voucher;
end $$;

create or replace function public.loyalty_wallet(p_store uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare customer uuid:=auth.uid();
begin
 if customer is null then raise exception 'login required'; end if;
 return jsonb_build_object(
 'rules',coalesce((select jsonb_build_object('unit_vnd',unit_vnd,'days',days) from public.loyalty_stores where store_id=p_store),(select to_jsonb(r) from public.loyalty_rules r)),
 'rewards',coalesce((select jsonb_agg(to_jsonb(r) order by cost) from public.loyalty_rewards r where active and r.shop=p_store),'[]'::jsonb),
 'shops',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'slug',s.slug,'enabled',ls.enabled,
   'rules',jsonb_build_object('unit_vnd',ls.unit_vnd,'days',ls.days),
   'rewards',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'cost',r.cost,'amount',r.amount) order by r.cost)
     from public.loyalty_rewards r where r.shop=s.id and r.active),'[]'::jsonb),
   'balance',public.loyalty_balance(customer,s.id),
   'expires',(select min(c.expires_at) from public.loyalty_credits c where c.shop=s.id and c.buyer=customer
     and c.reversed_at is null and c.points>c.spent and c.expires_at>now()),
   'vouchers',coalesce((select jsonb_agg(jsonb_build_object('code',v.code,'amount',v.amount) order by issued_at desc)
     from public.loyalty_vouchers v where v.buyer=customer and v.shop=s.id and v.used_order is null),'[]'::jsonb)
 ) order by s.name) from public.loyalty_stores ls join public.stores s on s.id=ls.store_id
 where s.status='active' and (p_store is null or s.id=p_store) and
 (ls.enabled or exists(select 1 from public.loyalty_credits c where c.shop=s.id and c.buyer=customer)
 or exists(select 1 from public.loyalty_vouchers v where v.shop=s.id and v.buyer=customer))),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.at desc) from (
   select * from (
    select c.earned_at as at,s.name,o.public_code as label,c.points as delta from public.loyalty_credits c
    join public.orders o on o.id=c.order_id join public.stores s on s.id=c.shop where c.buyer=customer
    union all
    select least(c.reversed_at,c.expires_at),s.name,case when c.reversed_at<=c.expires_at then 'Thu hồi' else 'Hết hạn' end,
      case when c.reversed_at<=c.expires_at then -c.points else c.spent-c.points end
    from public.loyalty_credits c join public.stores s on s.id=c.shop where c.buyer=customer and least(c.reversed_at,c.expires_at)<=now()
    union all
    select c.reversed_at,s.name,'Thu hồi điểm đã đổi',-c.spent from public.loyalty_credits c
      join public.stores s on s.id=c.shop where c.buyer=customer and c.reversed_at>c.expires_at
    union all
    select issued_at,s.name,'Đổi voucher',-cost from public.loyalty_vouchers v join public.stores s on s.id=v.shop where v.buyer=customer
   ) events where delta<>0 and p_store is null order by at desc limit 100
 ) h),'[]'::jsonb));
end $$;

notify pgrst, 'reload schema';
commit;
