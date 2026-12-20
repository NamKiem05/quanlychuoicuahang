begin;
-- Funding is fixed at issue time. Existing vouchers remain merchant-funded.
create table public.settlement_funds(
 reward uuid primary key references public.loyalty_rewards,
 budget bigint not null check(budget between 0 and 1000000000000),
 committed bigint not null default 0 check(committed between 0 and budget),
 enabled boolean not null
);
create table public.settlement_sponsored(
 voucher text primary key references public.loyalty_vouchers(code),
 amount bigint not null check(amount>0)
);
create table public.settlement_entries(
 id uuid primary key default gen_random_uuid(),
 shop uuid not null references public.stores,
 order_id uuid not null references public.orders,
 order_code text not null, amount bigint not null check(amount<>0),
 created_at timestamptz not null default now(),available_at timestamptz not null
);
create index settlement_shop_time on public.settlement_entries(shop,available_at);
create index settlement_order on public.settlement_entries(order_id);
create table public.settlement_payouts(
 id uuid primary key default gen_random_uuid(),shop uuid not null references public.stores,
 amount bigint not null check(amount>=100000),
 state text not null default 'requested' check(state in ('requested','approved','paid','rejected')),
 bank jsonb not null, reference text unique not null default ('GD'||upper(encode(extensions.gen_random_bytes(8),'hex'))),
 requested_by uuid not null,created_at timestamptz not null default now(),
 decided_by uuid,decided_at timestamptz,paid_by uuid,paid_at timestamptz,
 receipt text unique,reason text,request_key uuid not null,unique(shop,request_key)
);
create unique index settlement_one_open on public.settlement_payouts(shop) where state in ('requested','approved');
create table public.settlement_audit(
 id uuid primary key default gen_random_uuid(),actor uuid not null,action text not null,
 target uuid not null,details jsonb not null,created_at timestamptz not null default now()
);
alter table public.settlement_funds enable row level security;
alter table public.settlement_sponsored enable row level security;
alter table public.settlement_entries enable row level security;
alter table public.settlement_payouts enable row level security;
alter table public.settlement_audit enable row level security;
revoke all on public.settlement_funds,public.settlement_sponsored,public.settlement_entries,
 public.settlement_payouts,public.settlement_audit from public,anon,authenticated;

create function public.settlement_issue() returns trigger language plpgsql security definer set search_path='' as $$
declare f public.settlement_funds;
begin
 select * into f from public.settlement_funds where reward=new.reward for update;
 if found and f.enabled then
   if f.budget-f.committed<new.amount then raise exception 'sponsorship exhausted'; end if;
   update public.settlement_funds set committed=committed+new.amount where reward=new.reward;
   insert into public.settlement_sponsored values(new.code,new.amount);
 end if;
 return new;
end $$;
create trigger settlement_issue after insert on public.loyalty_vouchers for each row execute function public.settlement_issue();

-- Store-scoped lock serializes credits/reversals against payout reservations.
create function public.settlement_post() returns trigger language plpgsql security definer set search_path='' as $$
declare
 face bigint;
 previous bigint;
 target bigint:=0;
 delta bigint;
 unlock_at timestamptz;
begin
 if new.promotion_code is null then return new; end if;
 select s.amount into face from public.settlement_sponsored s join public.loyalty_vouchers v on v.code=s.voucher
 where v.code=new.promotion_code and v.shop=new.store_id and v.buyer=new.customer_user_id and v.used_order=new.id;
 if not found and not exists(select 1 from public.settlement_entries where order_id=new.id) then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.store_id::text,8431));
 select coalesce(sum(amount),0),max(available_at) into previous,unlock_at from public.settlement_entries where order_id=new.id;
 if new.status='completed' and new.payment_status='paid' and face is not null and new.discount_vnd=face then
   target:=face;
   if new.refunded_at is not null then
     target:=case when new.total_vnd<=0 then 0 else
       floor(face::numeric*greatest(0,new.total_vnd-coalesce(new.refund_amount_vnd,0))/new.total_vnd)::bigint end;
   end if;
 end if;
 delta:=target-previous;
 if delta<>0 then
   insert into public.settlement_entries(shop,order_id,order_code,amount,available_at)
   values(new.store_id,new.id,new.public_code,delta,case when delta>0 then now()+interval '72 hours' else unlock_at end);
 end if;
 return new;
end $$;
create trigger settlement_post after update of status,payment_status,refunded_at,refund_amount_vnd on public.orders
for each row execute function public.settlement_post();

create function public.settlement_totals(p_shop uuid)
returns table(waiting bigint,available bigint,reserved bigint,paid bigint)
language sql stable set search_path='' as $$
 with credits as (
 select coalesce(sum(amount) filter(where available_at>now()),0)::bigint waiting,
 coalesce(sum(amount) filter(where available_at<=now()),0)::bigint cleared
 from public.settlement_entries where shop=p_shop
 ), requests as (
 select coalesce(sum(amount) filter(where state in ('requested','approved')),0)::bigint reserved,
 coalesce(sum(amount) filter(where state='paid'),0)::bigint paid from public.settlement_payouts where shop=p_shop
 )
 select waiting,cleared-reserved-paid,reserved,paid from credits cross join requests
$$;

create function public.settlement_action(action text,payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
 who uuid:=auth.uid();
 target uuid:=(payload->>'id')::uuid;
 p public.settlement_payouts;
 bank_data jsonb;
 balance bigint;
 amount_requested bigint;
 note text:=trim(payload->>'note');
begin
 if who is null then raise exception 'forbidden'; end if;
 if action='request' then
   if public.has_store_role(target,array['owner']::public.store_member_role[]) is not true then raise exception 'forbidden'; end if;
   perform pg_advisory_xact_lock(hashtextextended(target::text,8431));
   if exists(select 1 from public.settlement_payouts where shop=target and request_key=(payload->>'key')::uuid) then return; end if;
   if exists(select 1 from public.settlement_payouts where shop=target and state in ('requested','approved')) then raise exception 'open payout'; end if;
   select available into balance from public.settlement_totals(target);
   amount_requested:=(payload->>'amount')::bigint;
   if amount_requested<100000 or amount_requested>balance then raise exception 'invalid amount'; end if;
   select jsonb_build_object('bank_code',bank_code,'bank_name',bank_name,'account_number',account_number,'account_name',account_name)
   into bank_data from public.store_payment_methods where store_id=target and is_enabled for share;
   if bank_data is null or bank_data->>'account_number' is distinct from payload->>'account' or
     bank_data->>'bank_code' is distinct from payload->>'bank' then raise exception 'bank changed'; end if;
   insert into public.settlement_payouts(shop,amount,bank,requested_by,request_key)
   values(target,amount_requested,bank_data,who,(payload->>'key')::uuid) returning * into p;
   target:=p.id;
 else
   if public.has_platform_permission('billing.manage') is not true then raise exception 'forbidden'; end if;
   if action='fund' then
     insert into public.settlement_funds(reward,budget,enabled)
     values(target,(payload->>'budget')::bigint,(payload->>'enabled')::boolean)
     on conflict(reward) do update set budget=excluded.budget,enabled=excluded.enabled;
   else
     select * into strict p from public.settlement_payouts where id=target for update;
     if p.requested_by=who then raise exception 'forbidden'; end if;
     perform pg_advisory_xact_lock(hashtextextended(p.shop::text,8431));
     select available into balance from public.settlement_totals(p.shop);
     if action='approve' and p.state='requested' then
       if balance<0 then raise exception 'invalid amount'; end if;
       if not exists(select 1 from public.store_payment_methods m where m.store_id=p.shop and m.is_enabled
         and m.account_number=p.bank->>'account_number' and m.bank_code=p.bank->>'bank_code'
         and m.account_name=p.bank->>'account_name') then raise exception 'bank changed'; end if;
       update public.settlement_payouts set state='approved',decided_by=who,decided_at=now() where id=target;
     elsif action='reject' and p.state=payload->>'state' and p.state in ('requested','approved') and (p.state='requested' or payload->>'confirm'='yes') and length(note) between 4 and 250 then
       update public.settlement_payouts set state='rejected',reason=note,decided_by=who,decided_at=now() where id=target;
     elsif action='paid' and p.state='approved' and length(note) between 5 and 100 and payload->>'confirm'='yes' then
       update public.settlement_payouts set state='paid',paid_by=who,paid_at=now(),receipt=upper(note) where id=target;
     else raise exception 'invalid transition'; end if;
   end if;
 end if;
 insert into public.settlement_audit(actor,action,target,details)
 values(who,action,target,jsonb_build_object('amount',amount_requested,'note',note,'budget',payload->>'budget','enabled',payload->>'enabled'));
end $$;

create function public.settlement_view(p_shop uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 admin boolean:=p_shop is null;
 result jsonb;
begin
 if auth.uid() is null then raise exception 'forbidden'; end if;
 if admin then
   if public.has_platform_permission('billing.manage') is not true then raise exception 'forbidden'; end if;
 else
   if public.has_store_role(p_shop,array['owner']::public.store_member_role[]) is not true then raise exception 'forbidden'; end if;
 end if;
 select jsonb_build_object(
 'funds',case when admin then (select jsonb_agg(jsonb_build_object('id',r.id,'cost',r.cost,'amount',r.amount,
  'budget',coalesce(f.budget,0),'enabled',coalesce(f.enabled,false),'committed',coalesce(f.committed,0),'active',r.active)
  order by r.cost) from public.loyalty_rewards r left join public.settlement_funds f on f.reward=r.id) end,
 'bank',case when not admin then (select jsonb_build_object('bank_name',bank_name,'bank_code',bank_code,'account_name',account_name,
 'account_number',account_number) from public.store_payment_methods where store_id=p_shop and is_enabled) end,
 'shops',(select jsonb_agg(to_jsonb(t)||jsonb_build_object('id',s.id,'name',s.name) order by s.name)
 from public.stores s cross join lateral public.settlement_totals(s.id) t
 where s.id=p_shop or (admin and exists(select 1 from public.settlement_entries e where e.shop=s.id))),
 'payouts',(select jsonb_agg(to_jsonb(x) order by x.open desc,x.created_at desc) from (
 select p.id,p.shop,s.name,p.amount,p.reference,p.state,p.created_at,p.receipt,p.paid_at,p.reason,
 p.state in ('requested','approved') as open,
 case when p.state in ('requested','approved') then p.bank end as bank,
 exists(select 1 from public.store_payment_methods m where m.store_id=p.shop and m.is_enabled
 and m.account_number=p.bank->>'account_number' and m.bank_code=p.bank->>'bank_code' and m.account_name=p.bank->>'account_name') bank_matches
 from public.settlement_payouts p join public.stores s on s.id=p.shop where admin or p.shop=p_shop
 ) x where x.open or x.id in (select id from public.settlement_payouts where (admin or shop=p_shop)
 and state in ('paid','rejected') order by created_at desc limit 100)),
 'entries',(select jsonb_agg(to_jsonb(e) order by e.created_at desc) from (
 select t.id,s.name,t.order_code,t.created_at,t.amount,t.available_at,t.available_at>now() waiting
 from public.settlement_entries t join public.stores s on s.id=t.shop where admin or t.shop=p_shop
 order by t.created_at desc limit 100) e)
 ) into result;
 return result;
end $$;

revoke all on function public.settlement_issue(),public.settlement_post(),public.settlement_totals(uuid),
 public.settlement_action(text,jsonb),public.settlement_view(uuid) from public,anon,authenticated;
grant execute on function public.settlement_action(text,jsonb),public.settlement_view(uuid) to authenticated;
commit;
