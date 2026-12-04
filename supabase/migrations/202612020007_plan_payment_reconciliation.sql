-- Service plan payments: reconciliation by platform admins, and plan time granted by an admin.
--
-- Money that reached GrowDesk but did not (or could not) activate a plan had no way out except SQL:
--   a) paid after the payment code was cancelled          -> status needs_review (no plan time);
--   b) an upgrade paid after its quote expired           -> approved, but its period already ended;
--   c) SePay transfers with a known code format that were not applied (wrong amount, unknown code,
--      a second transfer for a code already paid)        -> nothing was recorded at all;
--   d) VNPay charging a payment that was already paid    -> only in vnpay_ipn_events.
-- This migration adds:
--   * sepay_plan_transfer_events: every SePay plan transfer with a GGP code, written by the webhook
--     (one row per SePay transaction id), so case c leaves a trace;
--   * plan_payment_reviews: one decision per item (activated / refunded / dismissed), with a note,
--     the admin and the time. A refund is only recorded here: the money is sent back outside GrowDesk;
--   * admin_plan_review_queue(): the open items of a) to d);
--   * admin_activate_plan_payment(): case a, only when the amount received equals the price
--     (otherwise refund, and grant time if the customer should be compensated);
--   * admin_resolve_plan_money(): record a refund or "no action needed" for any open item;
--   * admin_grant_plan_time(): plan time given by an admin, stored as an approved 0₫ payment
--     (is_admin_grant) appended after the account's paid time. No revenue, like a trial; an account
--     that received a grant has had a plan, so it no longer gets a free trial;
--   * my_plan_payment_review(): lets a merchant see that a payment under review was refunded.
-- Fixes:
--   * admin_record_service_invoice_transfer (202611240002) did not set valid_from, required for
--     approved payments since 202611300007, so recording a bank transfer on an invoice failed; it
--     also always added one month instead of the payment's period_months.
--   * Invoices are not offered for admin grants (0₫), as for trials.
begin;

-- ---------------------------------------------------------------------------
-- 1. Admin grants on merchant_plan_payments
-- ---------------------------------------------------------------------------
alter table public.merchant_plan_payments
  add column is_admin_grant boolean not null default false,
  add column grant_reason text check (grant_reason is null or (char_length(grant_reason) between 3 and 500 and grant_reason = btrim(grant_reason))),
  add column granted_by uuid references auth.users(id) on delete restrict;

alter table public.merchant_plan_payments
  drop constraint merchant_plan_payments_amount_check,
  add constraint merchant_plan_payments_amount_check
    check (case when is_trial or is_admin_grant then amount_vnd = 0 and status = 'approved' else amount_vnd > 0 end),
  drop constraint merchant_plan_payments_approved_check,
  add constraint merchant_plan_payments_approved_check check ((status = 'approved') = (
    paid_at is not null and valid_until is not null
    and (sepay_transaction_id is not null or vnpay_transaction_no is not null or bank_reference is not null
      or is_trial or is_admin_grant))),
  add constraint merchant_plan_payments_grant_fields check (
    is_admin_grant = (grant_reason is not null) and is_admin_grant = (granted_by is not null)
    and not (is_admin_grant and is_trial)
    and (not is_admin_grant or (num_nonnulls(sepay_transaction_id, vnpay_transaction_no, bank_reference) = 0
      and upgrade_amount_vnd is null)));

-- Same as 202611180022, except that an admin grant does not depend on the payment channels.
create or replace function public.enforce_plan_payment_enabled() returns trigger
language plpgsql security definer set search_path = '' as $$
declare enabled boolean;
begin
  if new.is_admin_grant then return new; end if;
  select sepay_enabled into enabled from public.platform_payment_settings where id = true for share;
  if enabled is distinct from true then raise exception 'plan_payments_disabled' using errcode = 'P0001'; end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. SePay plan transfers log (written by /api/webhooks/sepay-merchant-plan with the service role)
-- ---------------------------------------------------------------------------
create table public.sepay_plan_transfer_events (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  transaction_id text not null unique check (char_length(transaction_id) between 1 and 120),
  payment_code text not null check (payment_code ~ '^GGP[A-F0-9]{16}$'),
  amount_vnd bigint not null check (amount_vnd > 0),
  result text not null check (char_length(result) between 1 and 60),
  gateway text check (char_length(gateway) <= 60),
  reference_code text check (char_length(reference_code) <= 120),
  transferred_at text check (char_length(transferred_at) <= 40),
  content text check (char_length(content) <= 500)
);
create index sepay_plan_transfer_events_code_idx on public.sepay_plan_transfer_events (payment_code, received_at desc);
alter table public.sepay_plan_transfer_events enable row level security;
revoke all on public.sepay_plan_transfer_events from public, anon, authenticated, service_role;
grant select, insert on public.sepay_plan_transfer_events to service_role;
grant select on public.sepay_plan_transfer_events to authenticated;
create policy sepay_plan_transfer_events_admin_read on public.sepay_plan_transfer_events for select to authenticated
  using ((select public.is_platform_admin()) and (select public.growdesk_session_is_active()));

-- ---------------------------------------------------------------------------
-- 3. Decisions
-- ---------------------------------------------------------------------------
create table public.plan_payment_reviews (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid references public.merchant_plan_payments(id) on delete restrict,
  sepay_transaction_id text check (char_length(sepay_transaction_id) between 1 and 120),
  vnpay_transaction_no text check (vnpay_transaction_no ~ '^[0-9]{1,15}$'),
  action text not null check (action in ('activated', 'refunded', 'dismissed')),
  refunded_amount_vnd integer check (refunded_amount_vnd > 0),
  note text not null check (char_length(note) between 3 and 1000 and note = btrim(note)),
  resolved_by uuid not null references auth.users(id) on delete restrict,
  resolved_at timestamptz not null default now(),
  check (num_nonnulls(payment_id, sepay_transaction_id, vnpay_transaction_no) = 1),
  check ((action = 'refunded') = (refunded_amount_vnd is not null)),
  check (action <> 'activated' or payment_id is not null)
);
create unique index plan_payment_reviews_payment_key on public.plan_payment_reviews (payment_id) where payment_id is not null;
create unique index plan_payment_reviews_sepay_key on public.plan_payment_reviews (sepay_transaction_id) where sepay_transaction_id is not null;
create unique index plan_payment_reviews_vnpay_key on public.plan_payment_reviews (vnpay_transaction_no) where vnpay_transaction_no is not null;
create index plan_payment_reviews_recent_idx on public.plan_payment_reviews (resolved_at desc);
alter table public.plan_payment_reviews enable row level security;
revoke all on public.plan_payment_reviews from public, anon, authenticated;
grant select on public.plan_payment_reviews to authenticated;
-- Admins only: notes are internal. Merchants see the outcome through my_plan_payment_review().
create policy plan_payment_reviews_admin_read on public.plan_payment_reviews for select to authenticated
  using ((select public.is_platform_admin()) and (select public.growdesk_session_is_active()));

-- ---------------------------------------------------------------------------
-- 4. Open items
-- ---------------------------------------------------------------------------
create function public.admin_plan_review_queue()
returns table(
  kind text, ref text, payment_id uuid, user_id uuid, customer_name text, store_name text,
  transfer_code text, plan text, expected_vnd bigint, received_vnd bigint, provider text,
  transaction_ref text, occurred_at timestamptz, can_activate boolean, has_later_payment boolean
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
  with items as (
    -- a) paid after the code was cancelled
    select 'cancelled_paid'::text as kind, p.id::text as ref, p.id as payment_id, p.user_id, p.transfer_code, p.plan,
      coalesce(p.upgrade_amount_vnd, p.amount_vnd)::bigint as expected_vnd, p.received_amount_vnd::bigint as received_vnd,
      case when p.vnpay_transaction_no is not null then 'vnpay' else 'sepay' end as provider,
      coalesce(p.sepay_transaction_id, p.vnpay_transaction_no) as transaction_ref, p.paid_at as occurred_at,
      (p.received_amount_vnd = coalesce(p.upgrade_amount_vnd, p.amount_vnd)
        and (p.upgrade_expires_at is null or p.upgrade_expires_at > now())) as can_activate,
      p.created_at as requested_at
    from public.merchant_plan_payments p
    where p.status = 'needs_review'
      and not exists (select 1 from public.plan_payment_reviews r where r.payment_id = p.id)
    union all
    -- b) upgrade paid after its quote expired
    select 'late_upgrade', p.id::text, p.id, p.user_id, p.transfer_code, p.plan,
      p.upgrade_amount_vnd::bigint, coalesce(p.received_amount_vnd, p.upgrade_amount_vnd)::bigint,
      case when p.vnpay_transaction_no is not null then 'vnpay' when p.sepay_transaction_id is not null then 'sepay' else 'bank' end,
      coalesce(p.sepay_transaction_id, p.vnpay_transaction_no, p.bank_reference), p.paid_at, false, p.created_at
    from public.merchant_plan_payments p
    where p.status = 'approved' and p.upgrade_expires_at is not null and p.paid_at >= p.upgrade_expires_at
      and not exists (select 1 from public.plan_payment_reviews r where r.payment_id = p.id)
    union all
    -- c) SePay transfers not applied: wrong amount, unknown code, or a second transfer for a paid code
    select 'sepay_unmatched', e.transaction_id, p.id, p.user_id, e.payment_code, p.plan,
      coalesce(p.upgrade_amount_vnd, p.amount_vnd)::bigint, e.amount_vnd, 'sepay', e.transaction_id, e.received_at, false, p.created_at
    from public.sepay_plan_transfer_events e
    left join public.merchant_plan_payments p on p.transfer_code = e.payment_code
    where (e.result in ('amount_mismatch', 'unknown_code')
        or (e.result = 'already_paid' and e.transaction_id is distinct from p.sepay_transaction_id))
      and not exists (select 1 from public.plan_payment_reviews r where r.sepay_transaction_id = e.transaction_id)
    union all
    -- d) VNPay successful charges that could not be applied (paid twice, or amount refused);
    --    VNPay retries an IPN, so one row per transaction (the first call).
    (select distinct on (e.transaction_no) 'vnpay_unmatched', e.transaction_no, p.id, p.user_id, p.transfer_code, p.plan,
      coalesce(p.upgrade_amount_vnd, p.amount_vnd)::bigint, e.amount_vnd, 'vnpay', e.transaction_no, e.received_at, false, p.created_at
    from public.vnpay_ipn_events e
    left join public.merchant_plan_payments p on p.transfer_code = substring(e.txn_ref from '^(GGP[A-F0-9]{16})')
    where e.signature_valid and e.transaction_no ~ '^[0-9]{1,15}$'
      and (e.result = 'paid_twice_needs_refund'
        or (e.result = 'amount_mismatch' and e.response_code = '00' and e.transaction_status = '00'))
      and not exists (select 1 from public.plan_payment_reviews r where r.vnpay_transaction_no = e.transaction_no)
    order by e.transaction_no, e.received_at)
  )
  select i.kind, i.ref, i.payment_id, i.user_id,
    coalesce(nullif(btrim(pr.display_name), ''), case when i.user_id is not null then 'Tài khoản ' || i.user_id::text end),
    s.name, i.transfer_code, i.plan, i.expected_vnd, i.received_vnd, i.provider, i.transaction_ref, i.occurred_at,
    i.can_activate,
    -- The account paid another plan payment after this one was requested (activating may double its time).
    exists (select 1 from public.merchant_plan_payments later
      where later.user_id = i.user_id and later.status = 'approved' and not later.is_trial and not later.is_admin_grant
        and later.id is distinct from i.payment_id and later.created_at > i.requested_at)
  from items i
  left join public.profiles pr on pr.id = i.user_id
  left join public.stores s on s.billing_owner_id = i.user_id
  order by i.occurred_at, i.ref;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Activating a payment made after its code was cancelled
-- ---------------------------------------------------------------------------
-- Same period rules as settle_merchant_plan_payment (202612010009): an upgrade runs from now to the
-- quoted end; anything else starts when the account's paid time ends and lasts period_months.
create function public.admin_activate_plan_payment(p_payment uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_buyer uuid;
  p public.merchant_plan_payments%rowtype;
  v_prior timestamptz;
  v_from timestamptz;
  v_until timestamptz;
begin
  if public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if char_length(v_note) not between 3 and 1000 then raise exception 'invalid note' using errcode = '22023'; end if;
  select user_id into v_buyer from public.merchant_plan_payments where id = p_payment;
  if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
  -- Same per-account lock as the payment webhooks and the invoice workflow.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_buyer::text, 142));
  select * into p from public.merchant_plan_payments where id = p_payment for update;
  if p.status <> 'needs_review' or exists (select 1 from public.plan_payment_reviews r where r.payment_id = p.id) then
    raise exception 'payment is not awaiting review' using errcode = '22023';
  end if;
  if p.received_amount_vnd is distinct from coalesce(p.upgrade_amount_vnd, p.amount_vnd) then
    raise exception 'amount differs from price' using errcode = '22023';
  end if;
  if p.upgrade_expires_at is not null and p.upgrade_expires_at <= now() then
    raise exception 'upgrade quote expired' using errcode = '22023';
  end if;

  if p.upgrade_expires_at is not null then
    v_from := now();
    v_until := p.upgrade_expires_at;
  else
    select max(valid_until) into v_prior from public.merchant_plan_payments where user_id = p.user_id and status = 'approved';
    v_from := greatest(now(), coalesce(v_prior, now()));
    v_until := v_from + make_interval(months => p.period_months);
  end if;

  update public.merchant_plan_payments
  set status = 'approved', cancelled_at = null, valid_from = v_from, valid_until = v_until
  where id = p.id;
  insert into public.plan_payment_reviews (payment_id, action, note, resolved_by)
  values (p.id, 'activated', v_note, auth.uid());
  return jsonb_build_object('valid_from', v_from, 'valid_until', v_until);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Recording a refund, or that an item needs no action
-- ---------------------------------------------------------------------------
-- p_kind: 'payment' (cancelled_paid / late_upgrade), 'sepay' (transaction id), 'vnpay' (transaction no).
-- The item must currently be open (as listed by admin_plan_review_queue).
create function public.admin_resolve_plan_money(p_kind text, p_ref text, p_action text, p_amount integer, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_ref text := btrim(coalesce(p_ref, ''));
  v_received bigint;
  v_payment uuid;
  v_buyer uuid;
  p public.merchant_plan_payments%rowtype;
begin
  if public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_action not in ('refunded', 'dismissed') or char_length(v_note) not between 3 and 1000
    or (p_action = 'refunded') <> (p_amount is not null) or (p_amount is not null and p_amount <= 0) then
    raise exception 'invalid decision' using errcode = '22023';
  end if;

  if p_kind = 'payment' then
    if v_ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'invalid item' using errcode = '22023';
    end if;
    v_payment := v_ref::uuid;
    select user_id into v_buyer from public.merchant_plan_payments where id = v_payment;
    if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_buyer::text, 142));
    select * into p from public.merchant_plan_payments where id = v_payment for update;
    if not (p.status = 'needs_review'
      or (p.status = 'approved' and p.upgrade_expires_at is not null and p.paid_at >= p.upgrade_expires_at)) then
      raise exception 'payment is not awaiting review' using errcode = '22023';
    end if;
    v_received := coalesce(p.received_amount_vnd, p.upgrade_amount_vnd, p.amount_vnd);
    if p_amount > v_received then raise exception 'refund exceeds amount received' using errcode = '22023'; end if;
    insert into public.plan_payment_reviews (payment_id, action, refunded_amount_vnd, note, resolved_by)
    values (v_payment, p_action, p_amount, v_note, auth.uid());

  elsif p_kind = 'sepay' then
    select e.amount_vnd into v_received
    from public.sepay_plan_transfer_events e
    left join public.merchant_plan_payments mp on mp.transfer_code = e.payment_code
    where e.transaction_id = v_ref
      and (e.result in ('amount_mismatch', 'unknown_code')
        or (e.result = 'already_paid' and e.transaction_id is distinct from mp.sepay_transaction_id));
    if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
    if p_amount > v_received then raise exception 'refund exceeds amount received' using errcode = '22023'; end if;
    insert into public.plan_payment_reviews (sepay_transaction_id, action, refunded_amount_vnd, note, resolved_by)
    values (v_ref, p_action, p_amount, v_note, auth.uid());

  elsif p_kind = 'vnpay' then
    select max(e.amount_vnd) into v_received
    from public.vnpay_ipn_events e
    where e.transaction_no = v_ref and e.signature_valid
      and (e.result = 'paid_twice_needs_refund'
        or (e.result = 'amount_mismatch' and e.response_code = '00' and e.transaction_status = '00'));
    if v_received is null then raise exception 'item not found' using errcode = 'P0002'; end if;
    if p_amount > v_received then raise exception 'refund exceeds amount received' using errcode = '22023'; end if;
    insert into public.plan_payment_reviews (vnpay_transaction_no, action, refunded_amount_vnd, note, resolved_by)
    values (v_ref, p_action, p_amount, v_note, auth.uid());

  else
    raise exception 'invalid item' using errcode = '22023';
  end if;
exception when unique_violation then
  raise exception 'item already resolved' using errcode = '23505';
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Plan time granted by an admin
-- ---------------------------------------------------------------------------
-- For the billing owner of a store: p_days of plan p_plan (on sale or retired), starting when the
-- account's paid time ends (now when it has none).
create function public.admin_grant_plan_time(p_store uuid, p_plan text, p_days integer, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_owner uuid;
  v_prior timestamptz;
  v_from timestamptz;
  v_until timestamptz;
  v_id uuid;
begin
  if public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 365 or char_length(v_reason) not between 3 and 500 then
    raise exception 'invalid grant' using errcode = '22023';
  end if;
  if not exists (select 1 from public.service_plans where code = p_plan and status <> 'draft') then
    raise exception 'invalid plan' using errcode = '22023';
  end if;
  select billing_owner_id into v_owner from public.stores where id = p_store;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  -- Stores without a billing owner (created before plans) already keep every feature.
  if v_owner is null then raise exception 'store has no billing owner' using errcode = '22023'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text, 142));
  select max(valid_until) into v_prior from public.merchant_plan_payments where user_id = v_owner and status = 'approved';
  v_from := greatest(now(), coalesce(v_prior, now()));
  v_until := v_from + make_interval(days => p_days);
  insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months, status, paid_at,
    valid_from, valid_until, is_admin_grant, grant_reason, granted_by)
  values (v_owner, p_plan, 0, 1, 'approved', now(), v_from, v_until, true, v_reason, auth.uid())
  returning id into v_id;
  return jsonb_build_object('payment_id', v_id, 'valid_from', v_from, 'valid_until', v_until);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Merchant side
-- ---------------------------------------------------------------------------
-- Outcome of the review of one of the signed-in account's own payments (no admin note).
create function public.my_plan_payment_review(payment_code text)
returns table(action text, refunded_amount_vnd integer, resolved_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.action, r.refunded_amount_vnd, r.resolved_at
  from public.merchant_plan_payments p
  join public.plan_payment_reviews r on r.payment_id = p.id
  where p.user_id = auth.uid() and p.transfer_code = payment_code;
$$;

-- Same as 202611300008, except that a payment under review that was refunded does not count as
-- having had a plan.
create or replace function public.merchant_trial_available(target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target_user is not null and not exists (
    select 1 from public.merchant_plan_payments p
    where p.user_id = target_user and (p.is_trial or p.status = 'approved'
      or (p.status = 'needs_review' and not exists (
        select 1 from public.plan_payment_reviews r where r.payment_id = p.id and r.action = 'refunded')))
  );
$$;

-- ---------------------------------------------------------------------------
-- 9. Invoices
-- ---------------------------------------------------------------------------
-- Same as 202611240002, with the period of the payment and its start (valid_from).
create or replace function public.admin_record_service_invoice_transfer(
  requested_invoice uuid, amount integer, paid_on timestamptz, reference text, note text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  inv public.service_invoices%rowtype;
  p public.merchant_plan_payments%rowtype;
  buyer uuid;
  requested_payment uuid;
  prior_expiry timestamptz;
  starts timestamptz;
  recorded_at timestamptz := now();
  normalized_reference text := upper(btrim(reference));
begin
  if public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if amount is null or amount <= 0 or paid_on is null or paid_on > recorded_at
    or normalized_reference is null or normalized_reference !~ '^[A-Z0-9][A-Z0-9 ./_-]{2,119}$'
    or char_length(note) > 1000 then raise exception 'invalid transfer' using errcode = '22023'; end if;
  select payment_id, customer_id into requested_payment, buyer from public.service_invoices where id = requested_invoice;
  if not found then raise exception 'invoice unavailable' using errcode = 'P0002'; end if;
  -- Use the same customer lock and lock order as the SePay workflow.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 142));
  select * into p from public.merchant_plan_payments where id = requested_payment for update;
  select * into inv from public.service_invoices where id = requested_invoice for update;
  if p.bank_reference = normalized_reference and p.received_amount_vnd = amount and p.paid_at = paid_on then return; end if;
  if p.user_id is distinct from inv.customer_id or inv.cancelled_at is not null
     or p.status <> 'pending' or paid_on < p.created_at
     or amount is distinct from inv.amount_vnd or amount is distinct from coalesce(p.upgrade_amount_vnd, p.amount_vnd)
     or p.upgrade_expires_at <= recorded_at then
    raise exception 'transfer requires reconciliation' using errcode = '22023';
  end if;
  select max(valid_until) into prior_expiry from public.merchant_plan_payments where user_id = buyer and status = 'approved';
  starts := case when p.upgrade_expires_at is not null then recorded_at else greatest(recorded_at, coalesce(prior_expiry, recorded_at)) end;
  update public.merchant_plan_payments set status = 'approved', paid_at = paid_on, received_amount_vnd = amount,
    bank_reference = normalized_reference, valid_from = starts,
    valid_until = coalesce(p.upgrade_expires_at, starts + make_interval(months => p.period_months))
  where id = p.id;
  update public.service_invoices set bank_note = nullif(btrim(note), ''),
    bank_recorded_by = auth.uid(), bank_recorded_at = recorded_at, service_starts_at = starts
  where id = inv.id;
end;
$$;

-- Same as 202611300008, refusing admin grants like trials.
create or replace function public.admin_create_service_invoice(requested_payment uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.merchant_plan_payments%rowtype; result uuid; customer text;
begin
  if public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into p from public.merchant_plan_payments where id = requested_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
  select id into result from public.service_invoices where payment_id = p.id;
  if found then return result; end if;
  if p.is_trial or p.is_admin_grant then raise exception 'free plan time has no invoice' using errcode = '22023'; end if;
  if p.status not in ('pending', 'approved') or (p.upgrade_expires_at is not null and
    coalesce(p.paid_at, now()) >= p.upgrade_expires_at) then
    raise exception 'payment requires reconciliation' using errcode = '22023';
  end if;
  select coalesce(nullif(trim(display_name), ''), 'Tài khoản ' || p.user_id::text) into customer from public.profiles where id = p.user_id;
  insert into public.service_invoices(payment_id, customer_id, customer_name, plan_name, amount_vnd, issued_by, store_id, store_name)
  values (p.id, p.user_id, coalesce(customer, 'Tài khoản ' || p.user_id::text),
    coalesce((select sp.name from public.service_plans sp where sp.code = p.plan), p.plan),
    coalesce(p.upgrade_amount_vnd, p.amount_vnd), auth.uid(),
    (select id from public.stores where billing_owner_id = p.user_id),
    (select name from public.stores where billing_owner_id = p.user_id))
  returning id into result;
  return result;
end;
$$;

create or replace function public.admin_service_invoice_candidates(term text, requested_plan text)
returns table(id uuid, plan text, transfer_code text, amount_vnd integer, store_name text, store_slug text, customer_name text)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.plan, p.transfer_code, coalesce(p.upgrade_amount_vnd, p.amount_vnd), s.name, s.slug,
    coalesce(nullif(btrim(pr.display_name), ''), 'Tài khoản ' || p.user_id::text)
  from public.merchant_plan_payments p
  left join lateral public.admin_invoice_billing_store(p.user_id) s on true
  left join public.profiles pr on pr.id = p.user_id
  where public.is_platform_admin() and public.growdesk_session_is_active()
    and p.status in ('pending', 'approved') and not p.is_trial and not p.is_admin_grant
    and (p.upgrade_expires_at is null or coalesce(p.paid_at, now()) < p.upgrade_expires_at)
    and not exists (select 1 from public.service_invoices i where i.payment_id = p.id)
    and (requested_plan is null or p.plan = requested_plan)
    and (coalesce(term, '') = '' or strpos(lower(concat_ws(' ', s.name, s.slug, pr.display_name, p.transfer_code)), lower(left(term, 80))) > 0)
  order by p.created_at desc, p.id limit 30;
$$;

-- ---------------------------------------------------------------------------
-- 10. Grants
-- ---------------------------------------------------------------------------
revoke all on function public.admin_plan_review_queue(), public.admin_activate_plan_payment(uuid, text),
  public.admin_resolve_plan_money(text, text, text, integer, text), public.admin_grant_plan_time(uuid, text, integer, text),
  public.my_plan_payment_review(text) from public, anon, authenticated;
grant execute on function public.admin_plan_review_queue(), public.admin_activate_plan_payment(uuid, text),
  public.admin_resolve_plan_money(text, text, text, integer, text), public.admin_grant_plan_time(uuid, text, integer, text),
  public.my_plan_payment_review(text) to authenticated;

notify pgrst, 'reload schema';
commit;
