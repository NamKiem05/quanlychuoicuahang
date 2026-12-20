begin;
create table public.service_topups(
 id uuid primary key default gen_random_uuid(),
 shop uuid not null references public.stores,
 owner_id uuid not null,
 amount bigint not null check(amount between 1000 and 100000000),
 reference text unique not null default ('GDW'||upper(encode(extensions.gen_random_bytes(8),'hex'))),
 request_key uuid not null,unique(shop,request_key),
 state text not null default 'pending' check(state in ('pending','credited','rejected','cancelled')),
 created_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid,
 receipt text unique,reason text,
 check((state='credited')=(receipt is not null))
);
create unique index service_one_pending on public.service_topups(shop) where state='pending';
create index service_topups_shop on public.service_topups(shop,state);
create table public.wallet_plan_charges(
 id uuid primary key default gen_random_uuid(),
 shop uuid not null references public.stores,
 buyer uuid not null, payment uuid not null unique references public.merchant_plan_payments,
 source text not null check(source in ('service','settlement')),
 amount bigint not null check(amount>0), created_at timestamptz not null default now()
);
create index wallet_charges_shop on public.wallet_plan_charges(shop,source);
alter table public.service_topups enable row level security;
alter table public.wallet_plan_charges enable row level security;
revoke all on public.service_topups,public.wallet_plan_charges from public,anon,authenticated;

-- Keep wallet evidence separate from external transaction identifiers.
alter table public.merchant_plan_payments
 add column wallet_charge uuid unique references public.wallet_plan_charges,
 add constraint merchant_plan_wallet_paid check(wallet_charge is null or
   (status='approved' and not is_trial and not is_admin_grant));

-- Some installations have additional channels (MoMo). Retain all existing evidence checks.
do $constraints$
declare approved text; evidence text;
begin
 select pg_get_constraintdef(oid) into strict approved from pg_constraint
 where conrelid='public.merchant_plan_payments'::regclass and conname='merchant_plan_payments_approved_check';
 select pg_get_constraintdef(oid) into strict evidence from pg_constraint
 where conrelid='public.merchant_plan_payments'::regclass and conname='merchant_plan_payments_one_evidence';
 if strpos(approved,'(bank_reference IS NOT NULL)')=0 or strpos(evidence,'num_nonnulls(')=0 then
   raise exception 'Review payment evidence rules before enabling wallets';
 end if;
 execute format('alter table public.merchant_plan_payments
 drop constraint merchant_plan_payments_approved_check,drop constraint merchant_plan_payments_one_evidence,
 add constraint merchant_plan_payments_approved_check %s,add constraint merchant_plan_payments_one_evidence %s',
 replace(approved,'(bank_reference IS NOT NULL)','(bank_reference IS NOT NULL OR wallet_charge IS NOT NULL)'),
 replace(evidence,'num_nonnulls(','num_nonnulls(wallet_charge,'));
end $constraints$;

create function public.service_balance(p_shop uuid) returns bigint language sql stable set search_path='' as $$
 select (coalesce((select sum(amount) from public.service_topups where shop=p_shop and state='credited'),0)
  -coalesce((select sum(amount) from public.wallet_plan_charges where shop=p_shop and source='service'),0))::bigint
$$;

-- Use the same available amount for payouts, approval and spending. Do not count a plan as a bank payout.
create or replace function public.settlement_totals(p_shop uuid)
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
 select waiting,cleared-reserved-paid-coalesce((select sum(amount) from public.wallet_plan_charges
 where shop=p_shop and source='settlement'),0)::bigint,reserved,paid from credits cross join requests
$$;

create function public.service_wallet(p_shop uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'forbidden'; end if;
 if p_shop is null then
   if public.has_platform_permission('billing.manage') is not true then raise exception 'forbidden'; end if;
 elsif public.has_store_role(p_shop,array['owner']::public.store_member_role[]) is not true then raise exception 'forbidden';
 end if;
 return jsonb_build_object(
 'service',case when p_shop is not null then public.service_balance(p_shop) else
   (select coalesce(sum(amount),0) from public.service_topups where state='credited')-
   (select coalesce(sum(amount),0) from public.wallet_plan_charges where source='service') end,
 'settlement',case when p_shop is not null then (select available from public.settlement_totals(p_shop)) end,
 'can_pay',exists(select 1 from public.stores where id=p_shop and billing_owner_id=auth.uid()),
 'topups',coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at desc) from (
   select a.id,a.created_at,a.amount,a.reference,a.state,a.decided_at,a.receipt,a.reason,s.name
   from public.service_topups a join public.stores s on a.shop=s.id
   where (p_shop is null or a.shop=p_shop) and (a.state='pending' or a.id in
   (select id from public.service_topups where state<>'pending' and (p_shop is null or shop=p_shop) order by created_at desc limit 100))
 ) t),'[]'::jsonb),
 'charges',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from (
   select a.id,s.name,a.created_at,a.amount,a.source,p.transfer_code,p.plan,p.valid_until
   from public.wallet_plan_charges a join public.stores s on s.id=a.shop join public.merchant_plan_payments p on p.id=a.payment
   where p_shop is null or a.shop=p_shop order by a.created_at desc limit 100
 ) c),'[]'::jsonb));
end $$;

create function public.service_topup_action(action text,p_id uuid,payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
 who uuid:=auth.uid();
 t public.service_topups;
 note text:=trim(payload->>'note');
begin
 if who is null then raise exception 'forbidden'; end if;
 if action='create' then
   if public.has_store_role(p_id,array['owner']::public.store_member_role[]) is not true or
     not exists(select 1 from public.stores where id=p_id and billing_owner_id=who) then raise exception 'forbidden'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p_id::text,8431));
   if exists(select 1 from public.service_topups where shop=p_id and request_key=(payload->>'key')::uuid) then return; end if;
   insert into public.service_topups(shop,owner_id,amount,request_key)
    values(p_id,who,(payload->>'amount')::bigint,(payload->>'key')::uuid);
   return;
 end if;
 select * into t from public.service_topups where id=p_id for update;
 if not found or t.state<>'pending' then raise exception 'closed request'; end if;
 if action='cancel' then
   if who<>t.owner_id or public.has_store_role(t.shop,array['owner']::public.store_member_role[]) is not true
    then raise exception 'forbidden'; end if;
   update public.service_topups set state='cancelled',decided_by=who,decided_at=now() where id=t.id;
   return;
 end if;
 if public.has_platform_permission('billing.manage') is not true or t.owner_id=who or
   public.has_store_role(t.shop,array['owner']::public.store_member_role[]) then raise exception 'forbidden'; end if;
 perform pg_advisory_xact_lock(hashtextextended(t.shop::text,8431));
 if action='credit' and payload->>'confirm'='yes' and (payload->>'amount')::bigint=t.amount
   and length(note) between 5 and 100 then
   if not exists(select 1 from public.stores where id=t.shop and billing_owner_id=t.owner_id) then raise exception 'changed owner'; end if;
   if exists(select 1 from public.merchant_plan_payments where bank_reference=upper(note) or sepay_transaction_id=upper(note))
     then raise exception 'duplicate receipt'; end if;
   update public.service_topups set state='credited',receipt=upper(note),decided_by=who,decided_at=now() where id=t.id;
 elsif action='reject' and length(note) between 4 and 250 then
   update public.service_topups set state='rejected',reason=note,decided_by=who,decided_at=now() where id=t.id;
 else raise exception 'invalid confirmation'; end if;
end $$;

create function public.pay_plan_from_wallet(p_shop uuid,p_code text,p_source text,p_amount bigint) returns void
language plpgsql security definer set search_path='' as $$
declare
 buyer_id uuid:=auth.uid();
 bill public.merchant_plan_payments;
 due bigint;
 balance bigint;
 charge uuid;
 starts timestamptz;
begin
 if buyer_id is null or public.has_store_role(p_shop,array['owner']::public.store_member_role[]) is not true
   or public.growdesk_mfa_pending() then raise exception 'forbidden'; end if;
 -- Same account lock as VNPay/SePay, same shop lock as settlement requests.
 perform pg_advisory_xact_lock(hashtextextended(buyer_id::text,142));
 select * into bill from public.merchant_plan_payments where user_id=buyer_id and transfer_code=p_code for update;
 if not found or bill.status<>'pending' or bill.is_trial or bill.is_admin_grant
   or bill.upgrade_expires_at<=clock_timestamp() then raise exception 'closed request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_shop::text,8431));
 perform id from public.stores where id=p_shop and billing_owner_id=buyer_id for share;
 if not found then raise exception 'forbidden'; end if;
 due:=coalesce(bill.upgrade_amount_vnd,bill.amount_vnd);
 if due<=0 or due is distinct from p_amount then raise exception 'amount changed'; end if;
 if p_source='service' then balance:=public.service_balance(p_shop);
 elsif p_source='settlement' then select available into balance from public.settlement_totals(p_shop);
 else raise exception 'invalid wallet'; end if;
 if balance is null or balance<due then raise exception 'insufficient balance'; end if;
 select greatest(now(),max(valid_until)) into starts from public.merchant_plan_payments
   where user_id=buyer_id and status='approved';
 if bill.upgrade_expires_at is not null then
   if bill.upgrade_expires_at<=clock_timestamp() then raise exception 'closed request'; end if;
   starts:=now();
 end if;
 insert into public.wallet_plan_charges(shop,buyer,payment,source,amount)
 values(p_shop,buyer_id,bill.id,p_source,due) returning id into charge;
 update public.merchant_plan_payments set status='approved',paid_at=now(),wallet_charge=charge,
 valid_from=starts,valid_until=coalesce(bill.upgrade_expires_at,starts+make_interval(months=>bill.period_months))
 where id=bill.id and status='pending';
 if not found then raise exception 'closed request'; end if;
end $$;
revoke all on function public.service_balance(uuid),public.service_wallet(uuid),public.service_topup_action(text,uuid,jsonb),
 public.pay_plan_from_wallet(uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.service_wallet(uuid),public.service_topup_action(text,uuid,jsonb),
 public.pay_plan_from_wallet(uuid,text,text,bigint) to authenticated;
commit;
