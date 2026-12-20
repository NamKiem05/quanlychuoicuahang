begin;
create table public.flash_campaigns (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(trim(title)) between 1 and 100),
 banner text check(banner ~ '^https://' and length(banner)<=2048),
 province smallint, min_discount int not null check(min_discount between 1 and 99),
 max_products int not null check(max_products between 1 and 100),
 per_customer int not null check(per_customer between 1 and 20),
 auto_approve boolean not null, paused boolean not null default false
);
create table public.flash_slots (
 id uuid primary key default gen_random_uuid(),
 campaign uuid not null references public.flash_campaigns,
 starts_at timestamptz not null, ends_at timestamptz not null,
 check(isfinite(starts_at) and isfinite(ends_at) and ends_at>starts_at)
);
create index flash_slot_dates on public.flash_slots(campaign,ends_at);
create table public.flash_items (
 id uuid primary key default gen_random_uuid(),
 slot uuid not null references public.flash_slots,
 store_id uuid not null references public.stores on delete cascade,
 product_id uuid not null references public.products on delete cascade,
 price bigint not null check(price>0), quota int not null check(quota between 1 and 100000),
 state text not null check(state in ('pending','approved','rejected','withdrawn')),
 unique(slot,product_id)
);
create index flash_store on public.flash_items(store_id);
create table public.flash_redemptions (
 id uuid primary key default gen_random_uuid(),
 item uuid not null references public.flash_items on delete cascade,
 customer uuid not null, quantity int not null check(quantity>0),
 price bigint not null, tx xid8 not null default pg_current_xact_id(),
 order_id uuid references public.orders on delete cascade, released_at timestamptz
);
create unique index flash_pending on public.flash_redemptions(tx,item) where order_id is null;
create index flash_usage on public.flash_redemptions(item,customer) where released_at is null;
create index flash_orders on public.flash_redemptions(order_id);
alter table public.flash_campaigns enable row level security;
alter table public.flash_slots enable row level security;
alter table public.flash_items enable row level security;
alter table public.flash_redemptions enable row level security;
revoke all on public.flash_campaigns,public.flash_slots,public.flash_items,public.flash_redemptions from public,anon,authenticated;

create function public.flash_store_ok(s public.stores, region smallint) returns boolean
language sql stable set search_path='' as $$
 select s.status='active' and (region is null or s.province_code=region)
 and not exists(select 1 from public.business_categories b where b.id=s.business_category_id and b.merchandise_mode='retail')
 and (s.billing_owner_id is null or 'promotions'=any(coalesce((
 select features from public.service_plans where code=public.merchant_current_plan(s.billing_owner_id)), '{}'::text[])))
$$;

create function public.flash_manage(action text, payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
 target uuid := (payload->>'id')::uuid;
 shop uuid := (payload->>'store')::uuid;
 dish uuid := (payload->>'product')::uuid;
 amount bigint := (payload->>'price')::bigint;
 c public.flash_campaigns;
 s public.flash_slots;
 t jsonb;
begin
 if action in ('register','withdraw') then
   if public.has_store_role(shop,array['owner']::public.store_member_role[]) is not true then raise exception 'forbidden'; end if;
   if action='withdraw' then
     update public.flash_items set state='withdrawn' where id=target and store_id=shop and state in ('pending','approved');
     if not found then raise exception 'invalid item'; end if;
     return;
   end if;
   select * into strict s from public.flash_slots where id=target;
   select * into strict c from public.flash_campaigns where id=s.campaign for update;
   if c.paused or s.ends_at<=clock_timestamp() or not exists(
     select 1 from public.stores st join public.products p on p.store_id=st.id
     where st.id=shop and public.flash_store_ok(st,c.province) and p.id=dish and p.status='active'
     and not p.variants_enabled and amount>0 and amount<coalesce(p.sale_price_vnd,p.price_vnd)
     and amount::numeric*100<=p.price_vnd::numeric*(100-c.min_discount)
   ) then raise exception 'invalid deal'; end if;
   if (select count(distinct i.product_id) from public.flash_items i join public.flash_slots sl on sl.id=i.slot
       where sl.campaign=c.id and i.store_id=shop and i.state in ('pending','approved') and i.product_id<>dish)>=c.max_products
     then raise exception 'product limit'; end if;
   insert into public.flash_items(slot,store_id,product_id,price,quota,state)
     values(target,shop,dish,amount,(payload->>'quota')::int,case when c.auto_approve then 'approved' else 'pending' end)
     on conflict(slot,product_id) do update set price=excluded.price,quota=excluded.quota,state=excluded.state
       where flash_items.store_id=shop and flash_items.state in ('rejected','withdrawn')
       and not exists(select 1 from public.flash_redemptions r where r.item=flash_items.id);
   if not found then raise exception 'duplicate deal'; end if;
   return;
 end if;
 if public.has_platform_permission('content.manage') is not true then raise exception 'forbidden'; end if;
 if action='create' then
   if coalesce(jsonb_array_length(payload->'slots'),0) not between 1 and 30 then raise exception 'invalid slots'; end if;
   insert into public.flash_campaigns(title,banner,province,min_discount,max_products,per_customer,auto_approve)
   values(trim(payload->>'title'),nullif(trim(payload->>'banner'),''),nullif(payload->>'province','')::smallint,
   (payload->>'discount')::int,(payload->>'max')::int,(payload->>'limit')::int,(payload->>'auto')::boolean) returning * into c;
   for t in select value from jsonb_array_elements(payload->'slots') loop
     s.starts_at := (t->>'start')::timestamptz;
     s.ends_at := (t->>'end')::timestamptz;
     if s.ends_at<=clock_timestamp() or exists(select 1 from public.flash_slots where campaign=c.id
       and starts_at<s.ends_at and ends_at>s.starts_at) then raise exception 'invalid slots'; end if;
     insert into public.flash_slots(campaign,starts_at,ends_at) values(c.id,s.starts_at,s.ends_at);
   end loop;
 elsif action in ('pause','resume') then
   update public.flash_campaigns set paused=(action='pause') where id=target;
   if not found then raise exception 'invalid campaign'; end if;
 elsif action in ('approved','rejected') then
   update public.flash_items set state=action where id=target and state='pending';
   if not found then raise exception 'invalid item'; end if;
 else raise exception 'invalid action'; end if;
end $$;

-- Only expose public fields. Management reads are scoped before aggregating sales.
create function public.flash_list(mode text default 'feed', shop uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if mode='admin' then
   if public.has_platform_permission('content.manage') is not true then raise exception 'forbidden'; end if;
 elsif mode='owner' then
   if public.has_store_role(shop,array['owner']::public.store_member_role[]) is not true then raise exception 'forbidden'; end if;
 elsif mode is distinct from 'feed' then raise exception 'forbidden'; end if;
 return (select jsonb_build_object('now',now(),'slots',coalesce(jsonb_agg(
   to_jsonb(c)||jsonb_build_object('slot',s.id,'start',s.starts_at,'end',s.ends_at,'items',coalesce(d.items,'[]'::jsonb))
   order by s.starts_at),'[]'::jsonb))
 from public.flash_slots s join public.flash_campaigns c on c.id=s.campaign
 cross join lateral (
   select jsonb_agg(jsonb_build_object('id',i.id,'product',p.id,'name',p.name,'image',p.image_url,
     'slug',st.slug,'store',st.name,'price',i.price,'original',p.price_vnd,'quota',i.quota,
     'state',i.state,'sold',u.sold,'remaining',greatest(0,least(i.quota-u.sold,p.stock_quantity)))
     order by i.id) items
   from public.flash_items i join public.products p on p.id=i.product_id and p.store_id=i.store_id
   join public.stores st on st.id=i.store_id
   cross join lateral (select coalesce(sum(quantity),0) sold from public.flash_redemptions where item=i.id and released_at is null) u
   where i.slot=s.id and (mode='admin' or (mode='owner' and i.store_id=shop) or
     (mode='feed' and i.state='approved' and public.flash_store_ok(st,c.province)
      and p.status='active' and not p.variants_enabled and i.price<coalesce(p.sale_price_vnd,p.price_vnd)
      and i.price::numeric*100<=p.price_vnd::numeric*(100-c.min_discount)
      and (s.starts_at>now() or (public.store_open_now(st.accepts_orders,st.order_hours)
        and (p.sold_out_until is null or p.sold_out_until<=now())))))
 ) d
 where mode='admin' or (mode='owner' and exists(select 1 from public.stores st where st.id=shop and public.flash_store_ok(st,c.province))
   and (d.items is not null or (not c.paused and s.ends_at>now())))
 or (mode='feed' and not c.paused and s.ends_at>now() and d.items is not null));
end $$;

-- A flash price is available only inside the transaction that reserved it.
create function public.flash_line(line jsonb, product uuid, extras bigint) returns bigint
language plpgsql set search_path='' as $$
declare result bigint;
begin
 select r.price+extras into result from public.flash_redemptions r join public.flash_items i on i.id=r.item
 where r.tx=pg_current_xact_id_if_assigned() and r.order_id is null and r.customer=auth.uid()
 and i.product_id=product and i.id=(line->>'flash_item_id')::uuid;
 if result is null or result is distinct from (line->>'flash_unit_vnd')::bigint then raise exception 'flash price changed'; end if;
 return result;
end $$;

-- Guard both price calculations (subtotal and snapshot). Fail migration on incompatible versions.
do $patch$
declare
 core text:=pg_get_functiondef('public.create_guest_order(text,text,text,text,jsonb)'::regprocedure);
 promo text:=pg_get_functiondef('public.create_guest_order_with_promotion(text,text,text,text,jsonb,text,text,text,double precision,double precision,text,text)'::regprocedure);
 price text:='coalesce(v_product.sale_price_vnd, v_product.price_vnd) + v_option_total';
 boundary text:='v_total := v_order.subtotal_vnd +';
begin
 if (length(core)-length(replace(core,price,'')))<>2*length(price)
 or strpos(promo,boundary)=0 or strpos(promo,'select * into v_promotion')=0
 or strpos(promo,'v_discount bigint;')=0 or (length(promo)-length(replace(promo,'v_order.subtotal_vnd','')))<>6*length('v_order.subtotal_vnd')
 then raise exception 'Checkout definition changed; review Flash Sale integration'; end if;
 execute replace(core,price,'case when v_item ? ''flash_item_id'' then public.flash_line(v_item,v_product.id,v_option_total) else '||price||' end');
 promo:=replace(left(promo,strpos(promo,boundary)-1),'v_order.subtotal_vnd','v_eligible')||substr(promo,strpos(promo,boundary));
 promo:=replace(promo,'v_discount bigint;','v_discount bigint; v_eligible bigint;');
 execute replace(promo,'select * into v_promotion',$body$
    v_eligible := v_order.subtotal_vnd;
    if exists(select 1 from public.flash_redemptions where tx=pg_current_xact_id_if_assigned() and order_id is null) then
      select v_eligible-coalesce(sum((x->>'flash_unit_vnd')::bigint*(x->>'quantity')::int),0)
      into v_eligible from jsonb_array_elements(requested_items) x where x ? 'flash_item_id';
    end if;
    select * into v_promotion$body$);
end $patch$;

create function public.create_flash_order(requested_store_slug text, requested_customer_name text, requested_customer_phone text,
 requested_customer_note text, requested_items jsonb, requested_payment_method text, requested_fulfillment text,
 requested_delivery_address text, requested_delivery_latitude double precision, requested_delivery_longitude double precision,
 requested_customer_email text, requested_promotion_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 buyer uuid:=auth.uid();
 st public.stores;
 r record;
 deal record;
 used bigint;
 mine bigint;
 result jsonb;
 oid uuid;
 deadline timestamptz;
begin
 if buyer is null or coalesce(jsonb_array_length(requested_items),0) not between 1 and 30 then raise exception 'flash login required'; end if;
 select * into st from public.stores where slug=lower(trim(requested_store_slug)) for share;
 if not found or public.store_open_now(st.accepts_orders,st.order_hours) is not true then raise exception 'flash unavailable'; end if;
 -- Follow the regular checkout lock order even in a mixed cart.
 perform p.id from public.products p where p.store_id=st.id and p.id in
 (select (x->>'product_id')::uuid from jsonb_array_elements(requested_items) x) order by p.id for update;
 for r in select (x->>'flash_item_id')::uuid id,sum((x->>'quantity')::int) qty
   from jsonb_array_elements(requested_items) x where x ? 'flash_item_id' group by 1 order by 1 loop
   select i.*,c.per_customer,s.starts_at,s.ends_at into deal from public.flash_items i
   join public.flash_slots s on s.id=i.slot join public.flash_campaigns c on c.id=s.campaign
   join public.products p on p.id=i.product_id and p.store_id=st.id
   where i.id=r.id and i.store_id=st.id and i.state='approved' and not c.paused
   and public.flash_store_ok(st,c.province) and p.status='active' and not p.variants_enabled
   and (p.sold_out_until is null or p.sold_out_until<=clock_timestamp())
   and i.price<coalesce(p.sale_price_vnd,p.price_vnd) and i.price::numeric*100<=p.price_vnd::numeric*(100-c.min_discount)
   for update of i for share of s,c;
   if not found or clock_timestamp()<deal.starts_at or clock_timestamp()>=deal.ends_at
     or exists(select 1 from jsonb_array_elements(requested_items) x where (x->>'flash_item_id')::uuid=r.id
       and (x->>'product_id')::uuid is distinct from deal.product_id)
     then raise exception 'flash unavailable'; end if;
   deadline:=least(deadline,deal.ends_at);
   select coalesce(sum(quantity),0),coalesce(sum(quantity) filter(where customer=buyer),0)
   into used,mine from public.flash_redemptions where item=r.id and released_at is null;
   if used+r.qty>deal.quota then raise exception 'flash sold out'; end if;
   if mine+r.qty>deal.per_customer then raise exception 'flash customer limit'; end if;
   insert into public.flash_redemptions(item,customer,quantity,price) values(r.id,buyer,r.qty,deal.price);
 end loop;
 if deadline is null then raise exception 'flash unavailable'; end if;
 result:=public.create_guest_order_with_promotion(requested_store_slug,requested_customer_name,requested_customer_phone,
   requested_customer_note,requested_items,requested_payment_method,requested_fulfillment,requested_delivery_address,
   requested_delivery_latitude,requested_delivery_longitude,requested_customer_email,requested_promotion_code);
 if result ? 'error' then
   delete from public.flash_redemptions where tx=pg_current_xact_id() and order_id is null;
   return result;
 end if;
 select id into oid from public.orders where public_code=result->>'public_code' and customer_user_id=buyer and store_id=st.id;
 if oid is null then raise exception 'flash login required'; end if;
 if clock_timestamp()>=deadline or public.store_open_now(st.accepts_orders,st.order_hours) is not true then raise exception 'flash unavailable'; end if;
 update public.flash_redemptions set order_id=oid where tx=pg_current_xact_id() and order_id is null;
 return result;
end $$;

create function public.release_flash() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.flash_redemptions set released_at=clock_timestamp() where order_id=new.id and released_at is null;
 return new;
end $$;
create trigger release_flash after update of status on public.orders for each row
 when (new.status in ('cancelled','rejected') and old.status is distinct from new.status) execute function public.release_flash();

revoke execute on function public.flash_store_ok(public.stores,smallint), public.flash_line(jsonb,uuid,bigint),
 public.release_flash(), public.flash_manage(text,jsonb), public.flash_list(text,uuid),
 public.create_flash_order(text,text,text,text,jsonb,text,text,text,double precision,double precision,text,text)
 from public,anon,authenticated;
grant execute on function public.flash_list(text,uuid) to anon,authenticated;
grant execute on function public.flash_manage(text,jsonb),
 public.create_flash_order(text,text,text,text,jsonb,text,text,text,double precision,double precision,text,text)
 to authenticated;
commit;
