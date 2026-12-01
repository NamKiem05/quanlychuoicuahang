-- VNPay for service plan payments (merchants paying GrowDesk). Bank transfer through SePay stays.
--
-- * The settlement of a plan payment moves into settle_merchant_plan_payment(), shared by SePay and
--   VNPay. confirm_merchant_plan_transfer() keeps its name, arguments, grants and results and now
--   calls it with provider 'sepay'; confirm_merchant_plan_vnpay() does the same for VNPay IPN calls.
-- * A paid plan payment records exactly one piece of evidence: a SePay transfer, a VNPay transaction,
--   a bank reference recorded by an admin, or nothing for a trial.
--   Fix: 202611300008 replaced the "approved" check without the admin bank reference, so recording a
--   transfer by hand (admin_record_service_invoice_transfer) was rejected; it is allowed again.
-- * vnpay_ipn_events keeps every IPN call (valid or not) with the answer sent back to VNPay.
-- * platform_payment_settings.vnpay_enabled (off by default) lets an admin offer VNPay.
begin;

alter table public.platform_payment_settings add column vnpay_enabled boolean not null default false;

alter table public.merchant_plan_payments
  add column vnpay_transaction_no text unique check (vnpay_transaction_no ~ '^[0-9]{1,15}$'),
  add column vnpay_bank_code text check (char_length(vnpay_bank_code) <= 20),
  add column vnpay_card_type text check (char_length(vnpay_card_type) <= 20);

alter table public.merchant_plan_payments
  drop constraint merchant_plan_payments_approved_check,
  add constraint merchant_plan_payments_approved_check check ((status = 'approved') = (
    paid_at is not null and valid_until is not null
    and (sepay_transaction_id is not null or vnpay_transaction_no is not null or bank_reference is not null or is_trial))),
  add constraint merchant_plan_payments_one_evidence
    check (num_nonnulls(sepay_transaction_id, vnpay_transaction_no, bank_reference) <= 1);

-- "needs_review" (paid after being cancelled) required a SePay transaction: VNPay may also be the payer.
do $$
declare constraint_name text;
begin
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.merchant_plan_payments'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%needs_review%received_amount_vnd%'
  loop
    execute format('alter table public.merchant_plan_payments drop constraint %I', constraint_name);
  end loop;
end $$;
alter table public.merchant_plan_payments add constraint merchant_plan_payments_review_evidence check (
  status <> 'needs_review' or (paid_at is not null and (sepay_transaction_id is not null or vnpay_transaction_no is not null)
    and received_amount_vnd is not null and valid_until is null));

-- Same rules as confirm_merchant_plan_transfer in 202611300007; only the evidence columns depend on the provider.
create function public.settle_merchant_plan_payment(payment_code text, received_amount integer, provider text,
  transaction_id text, bank_code text default null, card_type text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  payment public.merchant_plan_payments%rowtype;
  buyer uuid;
  prior_expiry timestamptz;
  starts timestamptz;
begin
  if provider is null or provider not in ('sepay', 'vnpay') then raise exception 'invalid_provider'; end if;
  if transaction_id is null or char_length(transaction_id) not between 1 and 120 then
    raise exception 'invalid_transaction_id';
  end if;
  select user_id into buyer from public.merchant_plan_payments where transfer_code = payment_code;
  if not found then return 'unknown_code'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 142));
  select * into payment from public.merchant_plan_payments where transfer_code = payment_code for update;
  if payment.status in ('approved', 'needs_review') then return 'already_paid'; end if;
  if payment.status = 'cancelled' then
    if received_amount is null or received_amount <= 0 then return 'amount_mismatch'; end if;
    update public.merchant_plan_payments set status = 'needs_review', paid_at = now(), received_amount_vnd = received_amount,
      sepay_transaction_id = case when provider = 'sepay' then transaction_id end,
      vnpay_transaction_no = case when provider = 'vnpay' then transaction_id end,
      vnpay_bank_code = case when provider = 'vnpay' then left(bank_code, 20) end,
      vnpay_card_type = case when provider = 'vnpay' then left(card_type, 20) end
      where id = payment.id;
    return 'cancelled_payment_needs_review';
  end if;
  if received_amount is distinct from coalesce(payment.upgrade_amount_vnd, payment.amount_vnd) then return 'amount_mismatch'; end if;

  select max(valid_until) into prior_expiry from public.merchant_plan_payments
    where user_id = buyer and status = 'approved';
  starts := case when payment.upgrade_expires_at is not null then now() else greatest(now(), coalesce(prior_expiry, now())) end;
  update public.merchant_plan_payments set status = 'approved', paid_at = now(),
    sepay_transaction_id = case when provider = 'sepay' then transaction_id end,
    vnpay_transaction_no = case when provider = 'vnpay' then transaction_id end,
    vnpay_bank_code = case when provider = 'vnpay' then left(bank_code, 20) end,
    vnpay_card_type = case when provider = 'vnpay' then left(card_type, 20) end,
    valid_from = starts,
    valid_until = coalesce(payment.upgrade_expires_at, starts + make_interval(months => payment.period_months))
    where id = payment.id;
  if payment.upgrade_expires_at <= now() then return 'upgrade_paid_after_expiry'; end if;
  return 'activated';
exception when unique_violation then
  return 'duplicate_transaction';
end;
$$;

create or replace function public.confirm_merchant_plan_transfer(payment_code text, received_amount integer, transaction_id text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  return public.settle_merchant_plan_payment(payment_code, received_amount, 'sepay', transaction_id);
end;
$$;

-- Called by the VNPay IPN route (service role) after it verified VNPay's signature and merchant code.
create function public.confirm_merchant_plan_vnpay(payment_code text, received_amount integer, transaction_no text,
  bank_code text, card_type text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if transaction_no is null or transaction_no !~ '^[0-9]{1,15}$' then raise exception 'invalid_transaction_id'; end if;
  return public.settle_merchant_plan_payment(payment_code, received_amount, 'vnpay', transaction_no, bank_code, card_type);
end;
$$;

revoke all on function public.settle_merchant_plan_payment(text, integer, text, text, text, text),
  public.confirm_merchant_plan_vnpay(text, integer, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.confirm_merchant_plan_vnpay(text, integer, text, text, text) to service_role;

create table public.vnpay_ipn_events (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  txn_ref text check (char_length(txn_ref) <= 100),
  transaction_no text check (char_length(transaction_no) <= 20),
  response_code text check (char_length(response_code) <= 4),
  transaction_status text check (char_length(transaction_status) <= 4),
  amount_vnd bigint,
  signature_valid boolean not null,
  result text not null check (char_length(result) between 1 and 60),
  rsp_code text not null check (rsp_code in ('00', '01', '02', '04', '97', '99')),
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object' and octet_length(params::text) <= 8000)
);
create index vnpay_ipn_events_txn_ref_idx on public.vnpay_ipn_events (txn_ref, received_at desc);
alter table public.vnpay_ipn_events enable row level security;
revoke all on public.vnpay_ipn_events from public, anon, authenticated, service_role;
grant select, insert on public.vnpay_ipn_events to service_role;
grant select on public.vnpay_ipn_events to authenticated;
create policy vnpay_ipn_events_admin_read on public.vnpay_ipn_events for select to authenticated
  using ((select public.is_platform_admin()) and (select public.growdesk_session_is_active()));

-- Invoices: VNPay as a payment method (same view as 202611250001 with two expressions extended).
create or replace view public.admin_service_invoice_view with (security_invoker = true) as
select i.id, i.invoice_number, i.payment_id, i.customer_id, i.customer_name, i.plan_name, i.amount_vnd,
  i.issued_at, i.issued_by, i.cancelled_at, i.cancelled_by, i.cancellation_reason,
  p.transfer_code, p.paid_at, p.status as payment_status,
  case when i.cancelled_at is not null then 'cancelled'
    when p.status = 'approved' and (p.upgrade_expires_at is null or p.paid_at < p.upgrade_expires_at) then 'paid'
    when p.status = 'pending' and p.upgrade_expires_at <= now() then 'review'
    when p.status = 'pending' and i.due_on < (now() at time zone 'Asia/Ho_Chi_Minh')::date then 'overdue'
    when p.status = 'pending' then 'unpaid' else 'review' end as invoice_status,
  i.due_on, coalesce(i.store_id, s.id) as store_id, coalesce(i.store_name, s.name) as store_name, s.slug as store_slug,
  i.description, i.internal_note, i.bank_note, p.plan as plan_code,
  p.valid_until, p.upgrade_expires_at, p.created_at as payment_requested_at,
  coalesce(p.bank_reference, p.sepay_transaction_id, p.vnpay_transaction_no) as transaction_reference,
  case when p.bank_reference is not null then 'bank' when p.sepay_transaction_id is not null then 'sepay'
    when p.vnpay_transaction_no is not null then 'vnpay' end as payment_method,
  i.bank_recorded_by, i.bank_recorded_at, p.received_amount_vnd,
  case when i.cancelled_at is null and p.status = 'approved'
    and (p.upgrade_expires_at is null or p.paid_at < p.upgrade_expires_at) then i.amount_vnd else 0 end as paid_vnd,
  case when i.cancelled_at is null and p.status = 'pending' and (p.upgrade_expires_at is null or p.upgrade_expires_at > now())
    then i.amount_vnd else 0 end as balance_vnd,
  greatest(0, (now() at time zone 'Asia/Ho_Chi_Minh')::date - i.due_on) as days_past_due,
  i.created_at, greatest(i.created_at, i.issued_at, i.cancelled_at, i.bank_recorded_at, p.paid_at) as updated_at,
  i.service_starts_at, s.phone as store_phone
from public.service_invoices i
join public.merchant_plan_payments p on p.id = i.payment_id and p.user_id = i.customer_id
left join lateral public.admin_invoice_billing_store(case when i.store_id is null and i.store_name is null then i.customer_id end) legacy on true
left join public.stores s on s.id = coalesce(i.store_id, legacy.id);

commit;

-- Rollback (only while no payment has a vnpay_transaction_no):
-- begin;
-- re-run the view from 202611250001_service_invoice_store_permissions.sql;
-- drop table public.vnpay_ipn_events;
-- re-run confirm_merchant_plan_transfer from 202611300007_service_plan_catalog.sql;
-- drop function public.confirm_merchant_plan_vnpay(text, integer, text, text, text),
--   public.settle_merchant_plan_payment(text, integer, text, text, text, text);
-- alter table public.merchant_plan_payments drop constraint merchant_plan_payments_review_evidence,
--   drop constraint merchant_plan_payments_one_evidence, drop constraint merchant_plan_payments_approved_check,
--   drop column vnpay_transaction_no, drop column vnpay_bank_code, drop column vnpay_card_type;
-- then restore the checks from 202611160015 and 202611300008, and
-- alter table public.platform_payment_settings drop column vnpay_enabled;
-- commit;
