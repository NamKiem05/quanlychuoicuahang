begin;
-- Points and vouchers stay with the store funding the discount.
create table public.loyalty_rules(
 singleton boolean primary key default true check(singleton),
 unit_vnd integer not null check(unit_vnd between 1000 and 10000000),
 days integer not null check(days between 1 and 3650)
);
insert into public.loyalty_rules(unit_vnd,days) values(10000,365);
create table public.loyalty_stores(
 store_id uuid primary key references public.stores on delete cascade,
 enabled boolean not null, changed_at timestamptz not null default now()
);
create table public.loyalty_rewards(
 id uuid primary key default gen_random_uuid(),
 cost integer not null check(cost between 1 and 1000000),
 amount integer not null check(amount between 1000 and 10000000),
 active boolean not null default true, unique(cost,amount)
);
insert into public.loyalty_rewards(cost,amount) values(50,10000),(100,25000),(200,55000);
create table public.loyalty_credits(
 order_id uuid primary key references public.orders on delete cascade,
 buyer uuid not null, shop uuid not null references public.stores on delete cascade,
 points bigint not null check(points>0), spent bigint not null default 0 check(spent between 0 and points),
 earned_at timestamptz not null default now(), expires_at timestamptz not null, reversed_at timestamptz
);
create index loyalty_fifo on public.loyalty_credits(buyer,shop,expires_at);
create table public.loyalty_vouchers(
 code text primary key default ('GD-'||upper(encode(extensions.gen_random_bytes(10),'hex'))),
 buyer uuid not null, shop uuid not null references public.stores on delete cascade,
 reward uuid not null references public.loyalty_rewards,
 cost integer not null, amount integer not null, issued_at timestamptz not null default now(),
 used_order uuid unique, request_key text not null check(length(request_key) between 8 and 100),
 unique(buyer,request_key)
);
create index loyalty_wallet on public.loyalty_vouchers(buyer,shop);
alter table public.loyalty_rules enable row level security;
alter table public.loyalty_rewards enable row level security;
alter table public.loyalty_stores enable row level security;
alter table public.loyalty_credits enable row level security;
alter table public.loyalty_vouchers enable row level security;
revoke all on public.loyalty_rules,public.loyalty_rewards,public.loyalty_stores,public.loyalty_credits,public.loyalty_vouchers from public,anon,authenticated;

-- A cancelled credit already converted to a voucher offsets future earnings.
create function public.loyalty_balance(customer uuid,store uuid) returns bigint
language sql stable set search_path='' as $$
 select coalesce(sum(case when reversed_at is not null then -spent
   when expires_at>now() then points-spent else 0 end),0)::bigint
 from public.loyalty_credits where buyer=customer and shop=store
$$;

create function public.loyalty_transition() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 rule public.loyalty_rules;
 earned bigint;
begin
 if new.customer_user_id is null then return new; end if;
 if new.status in ('cancelled','rejected') then
   update public.loyalty_vouchers set used_order=null where used_order=new.id;
 end if;
 if new.status='completed' and new.payment_status='paid' then
   if old.status='completed' and old.payment_status='paid' then return new; end if;
   if not exists(select 1 from public.loyalty_stores where store_id=new.store_id and enabled) then return new; end if;
   select * into strict rule from public.loyalty_rules;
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
create trigger loyalty_transition after update of status,payment_status on public.orders
for each row when(old.status is distinct from new.status or old.payment_status is distinct from new.payment_status)
execute function public.loyalty_transition();

create function public.loyalty_redeem(p_shop uuid,p_reward uuid,p_request text) returns text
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
 select * into offer from public.loyalty_rewards where id=p_reward and active for share;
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

create function public.loyalty_wallet(p_store uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare customer uuid:=auth.uid();
begin
 if customer is null then raise exception 'login required'; end if;
 return jsonb_build_object(
 'rules',(select to_jsonb(r) from public.loyalty_rules r),
 'rewards',coalesce((select jsonb_agg(to_jsonb(r) order by cost) from public.loyalty_rewards r where active),'[]'::jsonb),
 'shops',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'slug',s.slug,'enabled',ls.enabled,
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

create function public.loyalty_manage(action text, payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare shop uuid:=(payload->>'shop')::uuid;
begin
 if action in ('store','enroll') then
   if public.has_store_role(shop,array['owner']::public.store_member_role[]) is not true then raise exception 'forbidden'; end if;
   if action='enroll' then
     if public.merchant_plan_has_feature(shop,'promotions') is not true then raise exception 'forbidden'; end if;
     insert into public.loyalty_stores(store_id,enabled) values(shop,(payload->>'enabled')::boolean)
     on conflict(store_id) do update set enabled=excluded.enabled,changed_at=now();
   end if;
   return jsonb_build_object('enabled',exists(select 1 from public.loyalty_stores where store_id=shop and enabled),
     'rules',(select to_jsonb(r) from public.loyalty_rules r),
     'rewards',(select jsonb_agg(to_jsonb(r) order by cost) from public.loyalty_rewards r where active));
 end if;
 if public.has_platform_permission('billing.manage') is not true then raise exception 'forbidden'; end if;
 if action='rules' then
   update public.loyalty_rules set unit_vnd=(payload->>'unit')::int,days=(payload->>'days')::int where singleton;
 elsif action='add' then
   insert into public.loyalty_rewards(cost,amount) values((payload->>'cost')::int,(payload->>'amount')::int);
 elsif action='toggle' then
   update public.loyalty_rewards set active=(payload->>'active')::boolean where id=(payload->>'id')::uuid;
   if not found then raise exception 'invalid reward'; end if;
 elsif action<>'admin' then raise exception 'invalid action'; end if;
 return jsonb_build_object('rules',(select to_jsonb(r) from public.loyalty_rules r),
 'rewards',(select jsonb_agg(to_jsonb(r)||jsonb_build_object('issued',(select count(*) from public.loyalty_vouchers v where v.reward=r.id)) order by cost) from public.loyalty_rewards r),
 'earned',(select coalesce(sum(points),0) from public.loyalty_credits where reversed_at is null),
 'spent',(select coalesce(sum(cost),0) from public.loyalty_vouchers),
 'used',(select count(*) from public.loyalty_vouchers where used_order is not null),
 'stores',(select count(*) from public.loyalty_stores where enabled));
end $$;

-- Price ordinary and Flash Sale items through their original checkout paths.
-- No coupon stacking. Never consume a reward for less than its face value.
create function public.create_reward_order(requested_store_slug text, requested_customer_name text, requested_customer_phone text,
 requested_customer_note text, requested_items jsonb, requested_payment_method text, requested_fulfillment text,
 requested_delivery_address text, requested_delivery_latitude double precision, requested_delivery_longitude double precision,
 requested_customer_email text, requested_promotion_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 v public.loyalty_vouchers;
 result jsonb;
 ord public.orders;
 excluded_amount bigint:=0;
begin
 select * into v from public.loyalty_vouchers where buyer=auth.uid() and code=upper(trim(requested_promotion_code))
 and used_order is null and shop=(select id from public.stores where slug=requested_store_slug) for update;
 if not found then raise exception 'reward unavailable'; end if;
 if exists(select 1 from jsonb_array_elements(requested_items) x where x ? 'flash_item_id') then
   result:=public.create_flash_order(requested_store_slug,requested_customer_name,requested_customer_phone,
     requested_customer_note,requested_items,requested_payment_method,requested_fulfillment,requested_delivery_address,
     requested_delivery_latitude,requested_delivery_longitude,requested_customer_email,'');
   -- create_flash_order verified each unit including options against the locked menu.
   select sum((x->>'flash_unit_vnd')::bigint*(x->>'quantity')::int) into excluded_amount
     from jsonb_array_elements(requested_items) x where x ? 'flash_item_id';
 else
   result:=public.create_guest_order_with_promotion(requested_store_slug,requested_customer_name,requested_customer_phone,
     requested_customer_note,requested_items,requested_payment_method,requested_fulfillment,requested_delivery_address,
     requested_delivery_latitude,requested_delivery_longitude,requested_customer_email,'');
 end if;
 select * into ord from public.orders where public_code=result->>'public_code' and store_id=v.shop and customer_user_id=v.buyer for update;
 if not found or ord.subtotal_vnd-excluded_amount<v.amount or ord.discount_vnd<>0
    or (ord.payment_method='bank_transfer' and ord.total_vnd<=v.amount) then raise exception 'reward unavailable'; end if;
 update public.orders set promotion_code=v.code,discount_vnd=v.amount,total_vnd=ord.total_vnd-v.amount where id=ord.id;
 update public.loyalty_vouchers set used_order=ord.id where code=v.code;
 return result||jsonb_build_object('promotion_code',v.code,'discount_vnd',v.amount,'total_vnd',ord.total_vnd-v.amount);
end $$;
revoke all on function public.loyalty_balance(uuid,uuid),public.loyalty_transition(),public.loyalty_manage(text,jsonb),
 public.loyalty_wallet(uuid),public.loyalty_redeem(uuid,uuid,text),
 public.create_reward_order(text,text,text,text,jsonb,text,text,text,double precision,double precision,text,text)
 from public,anon,authenticated;
grant execute on function public.loyalty_manage(text,jsonb),public.loyalty_wallet(uuid),public.loyalty_redeem(uuid,uuid,text),
 public.create_reward_order(text,text,text,text,jsonb,text,text,text,double precision,double precision,text,text)
 to authenticated;
commit;
