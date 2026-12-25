-- Table bills closed automatically by SePay (decided 2026-12-26).
--
-- A table bill is several order rounds, so the per-order transfer reference (GD + 16 hex) cannot pay
-- it. When a cashier picks "Chuyển khoản" on a bill, the app asks for a payment request: the server
-- snapshots the rounds, the coupon and the amount to pay (computed here, never taken from the client)
-- and gives the bill its own reference, GB + 16 hex, put in the QR. When SePay reports a transfer with
-- that reference, to the same account and for exactly that amount, the bill is settled in the same
-- transaction, as if the cashier had confirmed it: same checks, same coupon use, method transfer,
-- confirmation source 'sepay', confirmed by the member who asked for the QR (so it shows in their
-- shift). Anything else (another amount, a round added after the QR was shown, a voided bill, a coupon
-- that ran out meanwhile) leaves the bill open and marks the request for review; the cashier then
-- checks the bank and closes the bill by hand, as before.
--
-- 1. table_bill_promotion_discount: the coupon formula, shared by the request and the settlement.
-- 2. settle_table_bill_core: the body of store_settle_table_bill with who confirmed and the source as
--    parameters; store_settle_table_bill keeps its checks and calls it (no change in behaviour).
-- 3. table_bill_payment_requests + store_request_table_bill_transfer / store_table_bill_transfer_status.
-- 4. process_sepay_table_bill_transfer for the webhook (service role only), idempotent on the SePay
--    transaction id through bank_transfer_webhook_events.
-- Needs 202612020005, 202612040005, 202612060001, 202612060008, 202612200005. Rerunning: not safe
-- (create table); see the rollback at the end.
begin;

-- 1. Coupon --------------------------------------------------------------------------------------

-- Discount of a coupon on a bill subtotal; raises 'promotion is unavailable' when it cannot be used.
-- With p_lock the coupon row is locked (the settlement, which then counts one use).
create function public.table_bill_promotion_discount(p_store_id uuid, p_code text, p_subtotal bigint, p_lock boolean)
returns table (promotion_id uuid, discount_vnd bigint)
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_today date := timezone('Asia/Ho_Chi_Minh', now())::date;
  v_promotion public.store_promotions%rowtype;
  v_discount bigint;
begin
  -- The plan is read for the signed-in member (store_plan_features is empty without one). The webhook
  -- has no user: the coupon was checked against the plan when the cashier asked for the QR.
  if auth.uid() is not null and not public.merchant_plan_has_feature(p_store_id, 'promotions') then
    raise exception 'promotions not in plan' using errcode = '42501';
  end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{2,23}$' then
    raise exception 'promotion is unavailable' using errcode = '22023';
  end if;
  if p_lock then
    select * into v_promotion from public.store_promotions where store_id = p_store_id and code = v_code for update;
  else
    select * into v_promotion from public.store_promotions where store_id = p_store_id and code = v_code;
  end if;
  if not found
    or not v_promotion.is_active
    or v_promotion.starts_on > v_today
    or (v_promotion.ends_on is not null and v_promotion.ends_on < v_today)
    or (v_promotion.usage_limit is not null and v_promotion.usage_count >= v_promotion.usage_limit)
    or p_subtotal < v_promotion.minimum_subtotal_vnd
    or p_subtotal <= 0 then
    raise exception 'promotion is unavailable' using errcode = '22023';
  end if;
  -- Same formula as create_guest_order_with_promotion, on the bill subtotal.
  if v_promotion.discount_type = 'percent' then
    v_discount := greatest(1::bigint, floor(p_subtotal::numeric * v_promotion.discount_value::numeric / 100)::bigint);
  else
    v_discount := least(p_subtotal, v_promotion.discount_value);
  end if;
  return query select v_promotion.id, least(p_subtotal, v_discount);
end;
$$;
revoke all on function public.table_bill_promotion_discount(uuid, text, bigint, boolean) from public, anon, authenticated;

-- 2. Settlement core -----------------------------------------------------------------------------

-- Body of store_settle_table_bill (202612020005), unchanged except who confirmed and the source.
-- Callers check who may settle; this function does not.
create function public.settle_table_bill_core(
  p_store_id uuid, p_table_id uuid, p_order_ids uuid[], p_promotion_code text,
  p_confirmed_by uuid, p_source text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_requested integer := cardinality(array(select distinct unnest(p_order_ids)));
  v_code text := upper(btrim(coalesce(p_promotion_code, '')));
  v_found integer;
  v_unpaid integer;
  v_subtotal bigint;
  v_promotion_id uuid;
  v_discount bigint := 0;
  v_applied bigint := 0;
  v_left bigint;
  v_share bigint;
  v_round record;
  v_index integer := 0;
begin
  if p_order_ids is null or v_requested not between 1 and 100 then
    raise exception 'invalid bill' using errcode = '22023';
  end if;
  if p_source not in ('manual', 'sepay') then
    raise exception 'invalid source' using errcode = '22023';
  end if;

  perform 1 from public.orders
  where store_id = p_store_id and id = any (p_order_ids)
  order by id
  for update;

  select count(*), count(*) filter (where payment_status <> 'paid'), coalesce(sum(subtotal_vnd), 0)
  into v_found, v_unpaid, v_subtotal
  from public.orders
  where store_id = p_store_id and table_id = p_table_id and fulfillment = 'dine_in'
    and id = any (p_order_ids) and status not in ('cancelled', 'rejected');
  if v_found <> v_requested then
    raise exception 'table bill changed' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where store_id = p_store_id and id = any (p_order_ids) and status = 'pending') then
    raise exception 'table bill has unconfirmed orders' using errcode = '22023';
  end if;

  -- The same bill sent again after it was paid (double click) changes nothing.
  if v_unpaid = 0 then
    return jsonb_build_object('orders', v_found, 'newly_paid', 0, 'subtotal_vnd', v_subtotal,
      'discount_vnd', (select coalesce(sum(discount_vnd), 0) from public.orders where store_id = p_store_id and id = any (p_order_ids)),
      'total_vnd', (select coalesce(sum(total_vnd), 0) from public.orders where store_id = p_store_id and id = any (p_order_ids)));
  end if;

  if v_code <> '' then
    if v_unpaid <> v_found
      or exists (select 1 from public.orders where store_id = p_store_id and id = any (p_order_ids) and promotion_code is not null) then
      raise exception 'table bill changed' using errcode = '22023';
    end if;
    select d.promotion_id, d.discount_vnd into v_promotion_id, v_discount
    from public.table_bill_promotion_discount(p_store_id, v_code, v_subtotal, true) d;

    -- Proportional shares, smallest rounds first; the largest round takes what rounding left.
    v_left := v_discount;
    for v_round in
      select id, subtotal_vnd from public.orders
      where store_id = p_store_id and id = any (p_order_ids)
      order by subtotal_vnd, created_at, id
    loop
      v_index := v_index + 1;
      v_share := case when v_index = v_found then v_left
        else floor(v_discount::numeric * v_round.subtotal_vnd / v_subtotal)::bigint end;
      v_share := least(v_share, v_round.subtotal_vnd, v_left);
      v_left := v_left - v_share;
      v_applied := v_applied + v_share;
      if v_share > 0 then
        update public.orders
        set promotion_code = v_code, discount_vnd = v_share, total_vnd = subtotal_vnd + delivery_fee_vnd - v_share
        where id = v_round.id;
      end if;
    end loop;

    update public.store_promotions set usage_count = usage_count + 1 where id = v_promotion_id;
  end if;

  update public.orders
  set payment_status = 'paid', payment_confirmed_at = now(), payment_confirmed_by = p_confirmed_by,
      payment_confirmation_source = p_source
  where store_id = p_store_id and id = any (p_order_ids) and payment_status <> 'paid';

  return jsonb_build_object('orders', v_found, 'newly_paid', v_unpaid, 'subtotal_vnd', v_subtotal,
    'discount_vnd', v_applied, 'promotion_code', nullif(v_code, ''),
    'total_vnd', (select coalesce(sum(total_vnd), 0) from public.orders where store_id = p_store_id and id = any (p_order_ids)));
end;
$$;
revoke all on function public.settle_table_bill_core(uuid, uuid, uuid[], text, uuid, text) from public, anon, authenticated;

-- The cashier's path: same checks as before, then the core. Still internal (reached through
-- store_settle_table_bill_paid_with -> _base, which check payments.collect and record the method).
create or replace function public.store_settle_table_bill(
  p_store_id uuid, p_table_id uuid, p_order_ids uuid[], p_promotion_code text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(p_store_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return public.settle_table_bill_core(p_store_id, p_table_id, p_order_ids, p_promotion_code, auth.uid(), 'manual');
end;
$$;
revoke all on function public.store_settle_table_bill(uuid, uuid, uuid[], text) from public, anon, authenticated;

-- 3. Payment requests ----------------------------------------------------------------------------

create table public.table_bill_payment_requests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  table_id uuid not null references public.store_tables (id) on delete cascade,
  -- Sorted, distinct: the bill as it was when the QR was shown.
  order_ids uuid[] not null check (cardinality(order_ids) between 1 and 100),
  promotion_code text,
  subtotal_vnd bigint not null check (subtotal_vnd >= 0),
  discount_vnd bigint not null default 0 check (discount_vnd >= 0),
  amount_vnd bigint not null check (amount_vnd > 0),
  payment_reference text not null unique check (payment_reference ~ '^GB[A-F0-9]{16}$'),
  account_number text not null,
  requested_by uuid not null references auth.users (id),
  -- open: waiting for the money; replaced: a newer QR was shown for the table; paid: the bill was
  -- closed by this transfer (or was already closed when it came); review: money came but the bill was
  -- not closed (amount, changed bill, coupon), see received_vnd and review_reason.
  status text not null default 'open' check (status in ('open', 'replaced', 'paid', 'review')),
  received_vnd bigint check (received_vnd > 0),
  review_reason text check (review_reason in ('account_mismatch', 'amount_mismatch', 'table_bill_changed')),
  provider_transaction_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index table_bill_payment_requests_table_open_idx
  on public.table_bill_payment_requests (store_id, table_id) where status = 'open';

-- Reached only through the functions below.
alter table public.table_bill_payment_requests enable row level security;
revoke all on public.table_bill_payment_requests from public, anon, authenticated;

-- A transfer that matched a table bill but did not close it is recorded with this result.
alter table public.bank_transfer_webhook_events drop constraint bank_transfer_webhook_events_result_check;
alter table public.bank_transfer_webhook_events add constraint bank_transfer_webhook_events_result_check
  check (result in ('confirmed', 'unmatched', 'account_mismatch', 'amount_mismatch', 'already_paid', 'closed_order', 'table_bill_changed'));
alter table public.bank_transfer_webhook_events
  add column table_bill_request_id uuid references public.table_bill_payment_requests (id) on delete set null;

-- Called when the cashier opens the QR. Same rules as settling by hand: payments.collect, an open
-- shift for staff (the owner needs none), the bill unchanged and confirmed. Needs the store's account
-- and a live SePay connection, otherwise 'sepay not connected' and the app falls back to confirming by
-- hand. Opening the QR again for the same bill returns the same request (same reference).
create function public.store_request_table_bill_transfer(
  p_store_id uuid, p_table_id uuid, p_order_ids uuid[], p_promotion_code text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[] := array(select distinct x from unnest(p_order_ids) x order by x);
  v_code text := nullif(upper(btrim(coalesce(p_promotion_code, ''))), '');
  v_found integer;
  v_unpaid integer;
  v_subtotal bigint;
  v_total bigint;
  v_discount bigint := 0;
  v_account text;
  v_request public.table_bill_payment_requests%rowtype;
begin
  if not public.has_store_permission(p_store_id, 'payments.collect') or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_order_ids is null or cardinality(v_ids) not between 1 and 100 then
    raise exception 'invalid bill' using errcode = '22023';
  end if;
  -- Same rule as orders_require_open_cash_shift (202612130003: only plans with cash shifts), checked
  -- now because the money comes in later.
  if public.has_store_role(p_store_id, array['staff']::public.store_member_role[])
    and public.merchant_plan_has_feature(p_store_id, 'cash_shifts')
    and not exists (select 1 from public.store_cash_shifts s where s.store_id = p_store_id and s.user_id = auth.uid() and s.closed_at is null) then
    raise exception 'cash shift required' using errcode = 'P0001';
  end if;

  select m.account_number into v_account
  from public.store_payment_methods m
  join public.store_sepay_webhook_keys k on k.store_id = m.store_id and k.enabled
  where m.store_id = p_store_id;
  if v_account is null then
    raise exception 'sepay not connected' using errcode = '22023';
  end if;

  select count(*), count(*) filter (where payment_status <> 'paid'), coalesce(sum(subtotal_vnd), 0), coalesce(sum(total_vnd), 0)
  into v_found, v_unpaid, v_subtotal, v_total
  from public.orders
  where store_id = p_store_id and table_id = p_table_id and fulfillment = 'dine_in'
    and id = any (v_ids) and status not in ('cancelled', 'rejected');
  if v_found <> cardinality(v_ids) or v_unpaid <> v_found then
    raise exception 'table bill changed' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where store_id = p_store_id and id = any (v_ids) and status = 'pending') then
    raise exception 'table bill has unconfirmed orders' using errcode = '22023';
  end if;
  if v_code is not null then
    if exists (select 1 from public.orders where store_id = p_store_id and id = any (v_ids) and promotion_code is not null) then
      raise exception 'table bill changed' using errcode = '22023';
    end if;
    select d.discount_vnd into v_discount from public.table_bill_promotion_discount(p_store_id, v_code, v_subtotal, false) d;
  end if;
  if v_total - v_discount <= 0 then
    raise exception 'nothing to pay' using errcode = '22023';
  end if;

  -- One QR per table at a time: the same bill gets its open request back, a different one replaces it.
  perform 1 from public.store_tables where id = p_table_id and store_id = p_store_id for update;
  select * into v_request from public.table_bill_payment_requests
  where store_id = p_store_id and table_id = p_table_id and status = 'open'
    and order_ids = v_ids and promotion_code is not distinct from v_code
    and amount_vnd = v_total - v_discount and account_number = v_account
  order by created_at desc limit 1;
  if not found then
    update public.table_bill_payment_requests set status = 'replaced', updated_at = now()
    where store_id = p_store_id and table_id = p_table_id and status = 'open';
    insert into public.table_bill_payment_requests (
      store_id, table_id, order_ids, promotion_code, subtotal_vnd, discount_vnd, amount_vnd,
      payment_reference, account_number, requested_by
    ) values (
      p_store_id, p_table_id, v_ids, v_code, v_subtotal, v_discount, v_total - v_discount,
      'GB' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)), v_account, auth.uid()
    ) returning * into v_request;
  end if;

  return jsonb_build_object('request_id', v_request.id, 'payment_reference', v_request.payment_reference,
    'amount_vnd', v_request.amount_vnd, 'discount_vnd', v_request.discount_vnd);
end;
$$;
revoke all on function public.store_request_table_bill_transfer(uuid, uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.store_request_table_bill_transfer(uuid, uuid, uuid[], text) to authenticated;

-- Polled by the open QR dialog. Null for another store's request.
create function public.store_table_bill_transfer_status(p_store_id uuid, p_request_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', r.status, 'amount_vnd', r.amount_vnd, 'received_vnd', r.received_vnd,
    'review_reason', r.review_reason)
  from public.table_bill_payment_requests r
  where r.id = p_request_id and r.store_id = p_store_id
    and public.has_store_permission(p_store_id, 'payments.collect') and public.growdesk_session_is_active();
$$;
revoke all on function public.store_table_bill_transfer_status(uuid, uuid) from public, anon, authenticated;
grant execute on function public.store_table_bill_transfer_status(uuid, uuid) to authenticated;

-- 4. Webhook -------------------------------------------------------------------------------------

create function public.process_sepay_table_bill_transfer(
  requested_store_id uuid,
  requested_transaction_id text,
  requested_account_number text,
  requested_amount_vnd bigint,
  requested_transfer_content text,
  requested_payment_reference text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_event_id uuid;
  v_request public.table_bill_payment_requests%rowtype;
  v_settled jsonb;
  v_unpaid integer;
  v_result text := 'unmatched';
begin
  if requested_store_id is null
    or length(trim(coalesce(requested_transaction_id, ''))) not between 1 and 120
    or length(trim(coalesce(requested_account_number, ''))) not between 1 and 30
    or requested_amount_vnd is null or requested_amount_vnd <= 0
    or upper(trim(coalesce(requested_payment_reference, ''))) !~ '^GB[A-F0-9]{16}$' then
    raise exception 'invalid bank transfer event' using errcode = '22023';
  end if;

  -- SePay retries a webhook it thinks failed: the second delivery of a transaction changes nothing.
  insert into public.bank_transfer_webhook_events (
    provider, provider_transaction_id, store_id, payment_reference, account_number, amount_vnd, transfer_content, result
  ) values (
    'sepay', trim(requested_transaction_id), requested_store_id, upper(trim(requested_payment_reference)),
    trim(requested_account_number), requested_amount_vnd, left(coalesce(requested_transfer_content, ''), 500), 'unmatched'
  )
  on conflict (provider, provider_transaction_id) do nothing
  returning id into v_event_id;
  if v_event_id is null then
    return 'duplicate';
  end if;

  select * into v_request from public.table_bill_payment_requests
  where store_id = requested_store_id and payment_reference = upper(trim(requested_payment_reference))
  for update;
  if not found then
    return v_result;
  end if;

  if v_request.status = 'paid' then
    v_result := 'already_paid';
  elsif v_request.account_number <> trim(requested_account_number) then
    v_result := 'account_mismatch';
  elsif v_request.amount_vnd <> requested_amount_vnd then
    v_result := 'amount_mismatch';
  else
    -- A replaced request still pays the bill if the bill is the same; the core checks it. A request
    -- whose rounds were partly paid since (another QR, cash) is not the bill the guest paid for.
    begin
      select count(*) filter (where payment_status <> 'paid') into v_unpaid
      from public.orders
      where store_id = requested_store_id and id = any (v_request.order_ids) and status not in ('cancelled', 'rejected');
      if v_unpaid between 1 and cardinality(v_request.order_ids) - 1 then
        raise exception 'table bill changed' using errcode = '22023';
      end if;
      v_settled := public.settle_table_bill_core(requested_store_id, v_request.table_id, v_request.order_ids,
        v_request.promotion_code, v_request.requested_by, 'sepay');
      if (v_settled ->> 'newly_paid')::integer = 0 then
        v_result := 'already_paid';
      elsif (v_settled ->> 'total_vnd')::bigint <> requested_amount_vnd then
        -- The coupon gave another discount than when the QR was shown: undo, the cashier decides.
        raise exception 'table bill changed' using errcode = '22023';
      else
        update public.orders set counter_payment_method = 'bank_transfer'
        where store_id = requested_store_id and id = any (v_request.order_ids)
          and payment_method = 'pay_at_counter' and counter_payment_method is null;
        v_result := 'confirmed';
      end if;
    exception when sqlstate '22023' or sqlstate '42501' then
      -- Changed or voided bill, unconfirmed round, coupon no longer usable: the bill stays open.
      v_result := 'table_bill_changed';
    end;
  end if;

  update public.table_bill_payment_requests
  set status = case when v_result in ('confirmed', 'already_paid') then 'paid' else 'review' end,
      received_vnd = requested_amount_vnd,
      review_reason = case when v_result in ('account_mismatch', 'amount_mismatch', 'table_bill_changed') then v_result end,
      provider_transaction_id = trim(requested_transaction_id),
      updated_at = now()
  where id = v_request.id;

  update public.bank_transfer_webhook_events
  set result = v_result, table_bill_request_id = v_request.id, order_id = v_request.order_ids[1]
  where id = v_event_id;

  return v_result;
end;
$$;
revoke all on function public.process_sepay_table_bill_transfer(uuid, text, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.process_sepay_table_bill_transfer(uuid, text, text, bigint, text, text) to service_role;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand, in this order):
--   drop function public.process_sepay_table_bill_transfer(uuid, text, text, bigint, text, text),
--     public.store_table_bill_transfer_status(uuid, uuid), public.store_request_table_bill_transfer(uuid, uuid, uuid[], text);
--   alter table public.bank_transfer_webhook_events drop column table_bill_request_id;
--   delete from public.bank_transfer_webhook_events where result = 'table_bill_changed';
--   restore bank_transfer_webhook_events_result_check without 'table_bill_changed';
--   drop table public.table_bill_payment_requests;
--   create or replace store_settle_table_bill from 202612020005 (then revoke it from public, anon, authenticated);
--   drop function public.settle_table_bill_core(uuid, uuid, uuid[], text, uuid, text),
--     public.table_bill_promotion_discount(uuid, text, bigint, boolean);
