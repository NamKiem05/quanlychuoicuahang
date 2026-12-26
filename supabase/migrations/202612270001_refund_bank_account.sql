-- Refund account from the guest, decided 2026-12-27.
--
-- A guest who paid by bank transfer gives the account to receive the money back:
--   * when cancelling a paid, still pending order: required (guest_cancel_order with 6 arguments);
--   * when the store cancelled or rejected a paid order: from the order page (guest_submit_refund_account),
--     and it can be corrected until the owner records the refund.
-- The account: holder name in capitals without accents (NGUYEN VAN A), account number (6-19 digits),
-- bank code of the VietQR list (the page offers only that list; the owner gets a QR to scan).
--
-- Privacy: the account lives in its own table with RLS and no policy, read only through
--   * store_refunds: the full number to the owner while the refund is due; managers and done rows see
--     the last 4 digits only;
--   * guest_refund_account: the guest sees the last 4 digits only.
-- Once the refund is recorded (orders.refunded_at set) a trigger drops the full number; holder, bank and
-- the last 4 digits stay for matching with the bank statement.
--
-- Rerunning: safe (if not exists / drop if exists / create or replace).

begin;

create table if not exists public.order_refund_accounts (
  order_id uuid primary key,
  store_id uuid not null,
  holder_name text not null check (char_length(holder_name) between 2 and 50 and holder_name ~ '^[A-Z]+( [A-Z]+)*$'),
  account_number text check (account_number is null or account_number ~ '^[0-9]{6,19}$'),
  account_last4 text not null check (account_last4 ~ '^[0-9]{4}$'),
  bank_code text not null check (bank_code ~ '^[A-Z0-9]{2,20}$'),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (order_id, store_id) references public.orders(id, store_id) on delete cascade,
  check (account_number is null or right(account_number, 4) = account_last4)
);
create index if not exists order_refund_accounts_store_idx on public.order_refund_accounts (store_id);

alter table public.order_refund_accounts enable row level security;
revoke all on table public.order_refund_accounts from public, anon, authenticated;

-- Checks and saves the account of one order. Internal: callers have already found and locked the order.
create or replace function public.save_order_refund_account(p_order public.orders, p_holder text, p_account text, p_bank text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_holder text := regexp_replace(upper(btrim(coalesce(p_holder, ''))), '\s+', ' ', 'g');
  v_account text := regexp_replace(coalesce(p_account, ''), '[\s.-]', '', 'g');
  v_bank text := upper(btrim(coalesce(p_bank, '')));
begin
  if char_length(v_holder) not between 2 and 50 or v_holder !~ '^[A-Z]+( [A-Z]+)*$'
    or v_account !~ '^[0-9]{6,19}$' or v_bank !~ '^[A-Z0-9]{2,20}$' then
    raise exception 'invalid refund account' using errcode = '22023';
  end if;
  insert into public.order_refund_accounts (order_id, store_id, holder_name, account_number, account_last4, bank_code)
  values (p_order.id, p_order.store_id, v_holder, v_account, right(v_account, 4), v_bank)
  on conflict (order_id) do update
    set holder_name = excluded.holder_name, account_number = excluded.account_number,
        account_last4 = excluded.account_last4, bank_code = excluded.bank_code, updated_at = now();
  return jsonb_build_object('holder_name', v_holder, 'bank_code', v_bank, 'account_last4', right(v_account, 4), 'submitted_at', now());
end;
$$;
revoke all on function public.save_order_refund_account(public.orders, text, text, text) from public, anon, authenticated;

-- The order of a guest: public code + phone, never a retail store (same rule as guest_cancel_order).
create or replace function public.find_guest_food_order(p_code text, p_phone text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders as o
  where o.public_code = upper(btrim(coalesce(p_code, '')))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')
  for update;
  if not found or exists (
    select 1 from public.stores s join public.business_categories c on c.id = s.business_category_id
    where s.id = v_order.store_id and c.merchandise_mode = 'retail'
  ) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  return v_order;
end;
$$;
revoke all on function public.find_guest_food_order(text, text) from public, anon, authenticated;

-- Guest cancel (rule of 202612090001: pending orders only, never dine-in). A paid transfer needs the
-- refund account, saved in the same transaction as the cancellation.
create or replace function public.guest_cancel_order(
  requested_public_code text,
  requested_customer_phone text,
  requested_reason text,
  requested_holder_name text,
  requested_account_number text,
  requested_bank_code text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_reason text := btrim(coalesce(requested_reason, ''));
  v_now timestamptz := now();
  v_paid boolean;
begin
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'invalid cancellation reason' using errcode = '22023';
  end if;

  v_order := public.find_guest_food_order(requested_public_code, requested_customer_phone);
  if v_order.fulfillment = 'dine_in' or v_order.status <> 'pending' then
    raise exception 'cancellation unavailable' using errcode = '22023';
  end if;

  v_paid := v_order.payment_method = 'bank_transfer' and v_order.payment_status = 'paid' and v_order.total_vnd > 0;
  if v_paid and nullif(btrim(coalesce(requested_account_number, '')), '') is null then
    raise exception 'refund account required' using errcode = '22023';
  end if;
  if v_paid then
    perform public.save_order_refund_account(v_order, requested_holder_name, requested_account_number, requested_bank_code);
  end if;

  perform public.restore_order_stock(v_order.store_id, v_order.id);
  update public.orders
  set status = 'cancelled',
      customer_cancelled_at = v_now,
      customer_cancel_reason = v_reason,
      cancellation_request_status = case when cancellation_request_status = 'pending' then 'approved' else cancellation_request_status end,
      cancellation_decided_at = case when cancellation_request_status = 'pending' then v_now else cancellation_decided_at end
  where id = v_order.id;

  return jsonb_build_object('status', 'cancelled', 'cancelled_at', v_now, 'reason', v_reason, 'refund_account', v_paid);
end;
$$;
revoke all on function public.guest_cancel_order(text, text, text, text, text, text) from public;
grant execute on function public.guest_cancel_order(text, text, text, text, text, text) to anon, authenticated;

-- The 3-argument call of older pages: same rules, so a paid transfer is refused until the page sends the account.
create or replace function public.guest_cancel_order(requested_public_code text, requested_customer_phone text, requested_reason text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.guest_cancel_order(requested_public_code, requested_customer_phone, requested_reason, null, null, null);
$$;
revoke all on function public.guest_cancel_order(text, text, text) from public;
grant execute on function public.guest_cancel_order(text, text, text) to anon, authenticated;

-- Account for an order the store cancelled or rejected after the transfer (or a correction), until refunded.
create or replace function public.guest_submit_refund_account(
  requested_public_code text,
  requested_customer_phone text,
  requested_holder_name text,
  requested_account_number text,
  requested_bank_code text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
begin
  v_order := public.find_guest_food_order(requested_public_code, requested_customer_phone);
  if v_order.status not in ('cancelled', 'rejected') or v_order.payment_method <> 'bank_transfer'
    or v_order.payment_status <> 'paid' or v_order.total_vnd <= 0 or v_order.refunded_at is not null then
    raise exception 'refund account unavailable' using errcode = '22023';
  end if;
  return public.save_order_refund_account(v_order, requested_holder_name, requested_account_number, requested_bank_code);
end;
$$;
revoke all on function public.guest_submit_refund_account(text, text, text, text, text) from public;
grant execute on function public.guest_submit_refund_account(text, text, text, text, text) to anon, authenticated;

-- What the guest sees of the account they gave: never the full number.
create or replace function public.guest_refund_account(requested_public_code text, requested_customer_phone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object('holder_name', a.holder_name, 'bank_code', a.bank_code, 'account_last4', a.account_last4,
      'submitted_at', a.submitted_at, 'updated_at', a.updated_at)
    into v_result
  from public.orders o
  join public.order_refund_accounts a on a.order_id = o.id and a.store_id = o.store_id
  where o.public_code = upper(btrim(coalesce(requested_public_code, '')))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g');
  return v_result;
end;
$$;
revoke all on function public.guest_refund_account(text, text) from public;
grant execute on function public.guest_refund_account(text, text) to anon, authenticated;

-- Once refunded, only the last 4 digits stay.
create or replace function public.drop_refunded_account_number()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.order_refund_accounts set account_number = null, updated_at = now()
  where order_id = new.id and account_number is not null;
  return new;
end;
$$;
revoke all on function public.drop_refunded_account_number() from public, anon, authenticated;
drop trigger if exists orders_drop_refunded_account_number on public.orders;
create trigger orders_drop_refunded_account_number
  after update of refunded_at on public.orders
  for each row when (old.refunded_at is null and new.refunded_at is not null)
  execute function public.drop_refunded_account_number();

-- store_refunds of 202612260006 plus the refund account columns.
drop function if exists public.store_refunds(uuid, boolean, date, date, integer, integer);
create function public.store_refunds(
  p_store uuid,
  p_done boolean,
  p_from date default null,
  p_to date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  kind text,
  row_id uuid,
  order_id uuid,
  public_code text,
  customer_name text,
  customer_phone text,
  order_status text,
  total_vnd bigint,
  amount_vnd bigint,
  happened_at timestamptz,
  recorded_by_name text,
  reference text,
  note text,
  account_holder text,     -- refund account given by the guest (cancelled orders only), or null
  account_bank_code text,
  account_number text,     -- full number: owner, refund still due; otherwise null
  account_last4 text,
  total_count bigint,
  total_amount_vnd bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_from timestamptz := (coalesce(p_from, date '2000-01-01')::timestamp) at time zone 'Asia/Ho_Chi_Minh';
  v_to timestamptz := ((coalesce(p_to, date '2100-01-01') + 1)::timestamp) at time zone 'Asia/Ho_Chi_Minh';
  v_owner boolean;
begin
  if not exists (
      select 1 from public.store_members m
      where m.store_id = p_store and m.user_id = (select auth.uid())
        and (m.role = 'owner' or m.staff_role = 'manager')
        and not public.is_dedicated_platform_account((select auth.uid())))
    or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  v_owner := exists (select 1 from public.store_members m
    where m.store_id = p_store and m.user_id = (select auth.uid()) and m.role = 'owner');

  if not coalesce(p_done, false) then
    return query
    with due as (
      select o.id, o.public_code, o.customer_name, o.customer_phone, o.status::text as order_status,
        o.total_vnd::bigint as total_vnd,
        coalesce((select max(ev.created_at) from public.store_order_events ev
          where ev.order_id = o.id and ev.store_id = o.store_id and ev.event_type = 'status'
            and ev.new_value in ('cancelled', 'rejected')), o.payment_expired_at, o.created_at) as cancelled_at
      from public.orders o
      where o.store_id = p_store and o.status in ('cancelled', 'rejected')
        and o.payment_method = 'bank_transfer' and o.payment_status = 'paid'
        and o.total_vnd > 0 and o.refunded_at is null
    )
    select 'cancelled'::text, d.id, d.id, d.public_code, d.customer_name, d.customer_phone, d.order_status,
      d.total_vnd, d.total_vnd, d.cancelled_at, null::text, null::text, null::text,
      a.holder_name, a.bank_code, case when v_owner then a.account_number end, a.account_last4,
      count(*) over (), sum(d.total_vnd) over ()::bigint
    from due d
    left join public.order_refund_accounts a on a.order_id = d.id and a.store_id = p_store
    order by d.cancelled_at, d.id
    limit v_limit offset v_offset;
    return;
  end if;

  return query
  with done as (
    select 'cancelled'::text as kind, o.id as row_id, o.id as order_id, o.public_code, o.customer_name, o.customer_phone,
      o.status::text as order_status, o.total_vnd::bigint as total_vnd, o.refund_amount_vnd::bigint as amount_vnd,
      o.refunded_at as happened_at, o.refunded_by as recorded_by, o.refund_reference as reference, o.refund_note as note
    from public.orders o
    where o.store_id = p_store and o.refunded_at is not null
      and o.refunded_at >= v_from and o.refunded_at < v_to
    union all
    select 'partial', a.id, o.id, o.public_code, o.customer_name, o.customer_phone,
      o.status::text, o.total_vnd::bigint, a.amount_vnd::bigint, a.created_at, a.created_by, null, a.reason
    from public.order_adjustments a
    join public.orders o on o.id = a.order_id and o.store_id = a.store_id
    where a.store_id = p_store and a.kind = 'refund'
      and a.created_at >= v_from and a.created_at < v_to
  )
  select d.kind, d.row_id, d.order_id, d.public_code, d.customer_name, d.customer_phone, d.order_status,
    d.total_vnd, d.amount_vnd, d.happened_at,
    case when d.recorded_by is null then null else public.store_member_display_name(d.recorded_by) end,
    d.reference, d.note,
    ra.holder_name, ra.bank_code, null::text, ra.account_last4,
    count(*) over (), sum(d.amount_vnd) over ()::bigint
  from done d
  left join public.order_refund_accounts ra on d.kind = 'cancelled' and ra.order_id = d.order_id and ra.store_id = p_store
  order by d.happened_at desc, d.row_id
  limit v_limit offset v_offset;
end;
$$;
revoke all on function public.store_refunds(uuid, boolean, date, date, integer, integer) from public, anon, authenticated;
grant execute on function public.store_refunds(uuid, boolean, date, date, integer, integer) to authenticated;

commit;

-- Rollback:
--   drop function public.guest_cancel_order(text, text, text, text, text, text);
--   rerun guest_cancel_order(text, text, text) of 202612090001 (with its grants);
--   drop function public.guest_submit_refund_account(text, text, text, text, text);
--   drop function public.guest_refund_account(text, text);
--   drop trigger orders_drop_refunded_account_number on public.orders;
--   drop function public.drop_refunded_account_number(), public.save_order_refund_account(public.orders, text, text, text),
--     public.find_guest_food_order(text, text);
--   rerun store_refunds of 202612260006 (with its grants);
--   drop table public.order_refund_accounts;
