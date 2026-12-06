-- Cash shifts (decided 2026-12-06): each member who takes money (cashier, manager, owner, shipper with
-- cash on delivery) opens a shift with the float in the drawer and closes it with the cash counted.
--   Expected cash = opening float + cash this member collected during the shift. Collected money is read
--   from the orders themselves: payment_confirmed_by / payment_confirmed_at (a cash order is recorded
--   for whoever completed it, a table bill for whoever settled it) and the payment method; cancelled or
--   rejected orders are left out. Computed by the server at closing, never sent by the browser.
--   One open shift per member and store. A closed shift cannot be changed.
--   Members see their own shifts; the owner sees every shift of the store.
-- Needs 202612040005 (orders.counter_payment_method) and 202612060002 (staff roles with shipper).
-- Rerunning: safe.
begin;

create table if not exists public.store_cash_shifts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  opened_at timestamptz not null default now(),
  opening_cash_vnd bigint not null check (opening_cash_vnd between 0 and 1000000000),
  closed_at timestamptz,
  cash_collected_vnd bigint,
  cash_orders integer,
  transfer_collected_vnd bigint,
  transfer_orders integer,
  unrecorded_vnd bigint,
  expected_cash_vnd bigint,
  counted_cash_vnd bigint check (counted_cash_vnd between 0 and 10000000000),
  note text not null default '' check (char_length(note) <= 500),
  constraint store_cash_shifts_closed_complete check (
    (closed_at is null and counted_cash_vnd is null and expected_cash_vnd is null)
    or (closed_at is not null and counted_cash_vnd is not null and expected_cash_vnd is not null)
  )
);
create unique index if not exists store_cash_shifts_one_open_idx on public.store_cash_shifts(store_id, user_id) where closed_at is null;
create index if not exists store_cash_shifts_store_time_idx on public.store_cash_shifts(store_id, opened_at desc);

alter table public.store_cash_shifts enable row level security;
revoke all on public.store_cash_shifts from public, anon, authenticated;
grant select on public.store_cash_shifts to authenticated;
drop policy if exists store_cash_shifts_read on public.store_cash_shifts;
create policy store_cash_shifts_read on public.store_cash_shifts for select to authenticated using (
  (user_id = (select auth.uid()) and public.has_store_role(store_id))
  or public.has_store_role(store_id, array['owner']::public.store_member_role[])
);

/** Money a member collected in [p_from, p_to): cash, transfer, and table bills without a recorded method. */
create or replace function public.cash_shift_totals(p_store uuid, p_user uuid, p_from timestamptz, p_to timestamptz)
returns table(cash_vnd bigint, cash_orders integer, transfer_vnd bigint, transfer_orders integer, unrecorded_vnd bigint)
language sql stable security definer set search_path = '' as $$
  with paid as (
    select o.total_vnd::bigint as amount,
      case
        when o.payment_method in ('cash_on_pickup', 'cash_on_delivery') then 'cash'
        when o.payment_method = 'pay_at_counter' and o.counter_payment_method = 'cash' then 'cash'
        when o.payment_method = 'bank_transfer' then 'transfer'
        when o.payment_method = 'pay_at_counter' and o.counter_payment_method = 'bank_transfer' then 'transfer'
        else 'unrecorded'
      end as kind
    from public.orders o
    where o.store_id = p_store and o.payment_confirmed_by = p_user and o.payment_status = 'paid'
      and o.payment_confirmed_at >= p_from and o.payment_confirmed_at < p_to
      and o.status not in ('cancelled', 'rejected')
  )
  select coalesce(sum(amount) filter (where kind = 'cash'), 0)::bigint,
    (count(*) filter (where kind = 'cash'))::integer,
    coalesce(sum(amount) filter (where kind = 'transfer'), 0)::bigint,
    (count(*) filter (where kind = 'transfer'))::integer,
    coalesce(sum(amount) filter (where kind = 'unrecorded'), 0)::bigint
  from paid;
$$;

/** Whoever takes money for the store may run a cash shift. */
create or replace function public.can_run_cash_shift(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_store_permission(p_store, 'payments.collect') or public.has_store_permission(p_store, 'orders.deliver');
$$;

/** Opens a shift for the caller with the float in the drawer. Returns its id. */
create or replace function public.store_open_cash_shift(p_store uuid, p_opening_cash bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.can_run_cash_shift(p_store) then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_opening_cash > 1000000000 then
    raise exception 'invalid amount' using errcode = '22023';
  end if;
  insert into public.store_cash_shifts(store_id, user_id, opening_cash_vnd)
  values (p_store, auth.uid(), p_opening_cash)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'shift already open' using errcode = '23505';
end;
$$;

/** The money of a shift so far (open) or at closing (closed): its owner or the store owner only. */
create or replace function public.store_cash_shift_summary(p_shift uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.store_cash_shifts; t record;
begin
  select * into s from public.store_cash_shifts where id = p_shift;
  if s.id is null or not (
    (s.user_id = auth.uid() and public.has_store_role(s.store_id))
    or public.has_store_role(s.store_id, array['owner']::public.store_member_role[])
  ) then raise exception 'shift not found' using errcode = 'P0002'; end if;
  if s.closed_at is not null then
    return jsonb_build_object('cash_vnd', s.cash_collected_vnd, 'cash_orders', s.cash_orders,
      'transfer_vnd', s.transfer_collected_vnd, 'transfer_orders', s.transfer_orders,
      'unrecorded_vnd', s.unrecorded_vnd, 'expected_cash_vnd', s.expected_cash_vnd);
  end if;
  select * into t from public.cash_shift_totals(s.store_id, s.user_id, s.opened_at, now());
  return jsonb_build_object('cash_vnd', t.cash_vnd, 'cash_orders', t.cash_orders,
    'transfer_vnd', t.transfer_vnd, 'transfer_orders', t.transfer_orders,
    'unrecorded_vnd', t.unrecorded_vnd, 'expected_cash_vnd', s.opening_cash_vnd + t.cash_vnd);
end;
$$;

/**
 * Closes the caller's open shift with the cash counted in the drawer. The totals and the expected cash
 * are computed here and stored with the shift. Returns the summary of the closed shift.
 */
create or replace function public.store_close_cash_shift(p_shift uuid, p_counted_cash bigint, p_note text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.store_cash_shifts; t record; v_now timestamptz := now();
begin
  if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash > 10000000000 then
    raise exception 'invalid amount' using errcode = '22023';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'invalid note' using errcode = '22023'; end if;
  select * into s from public.store_cash_shifts where id = p_shift for update;
  if s.id is null or s.user_id is distinct from auth.uid() or not public.has_store_role(s.store_id) then
    raise exception 'shift not found' using errcode = 'P0002';
  end if;
  if s.closed_at is not null then raise exception 'shift already closed' using errcode = '22023'; end if;
  select * into t from public.cash_shift_totals(s.store_id, s.user_id, s.opened_at, v_now);
  update public.store_cash_shifts set
    closed_at = v_now,
    cash_collected_vnd = t.cash_vnd, cash_orders = t.cash_orders,
    transfer_collected_vnd = t.transfer_vnd, transfer_orders = t.transfer_orders,
    unrecorded_vnd = t.unrecorded_vnd,
    expected_cash_vnd = s.opening_cash_vnd + t.cash_vnd,
    counted_cash_vnd = p_counted_cash,
    note = btrim(coalesce(p_note, ''))
  where id = s.id;
  return jsonb_build_object('cash_vnd', t.cash_vnd, 'cash_orders', t.cash_orders,
    'transfer_vnd', t.transfer_vnd, 'transfer_orders', t.transfer_orders,
    'unrecorded_vnd', t.unrecorded_vnd, 'expected_cash_vnd', s.opening_cash_vnd + t.cash_vnd,
    'counted_cash_vnd', p_counted_cash);
end;
$$;

revoke all on function public.cash_shift_totals(uuid, uuid, timestamptz, timestamptz), public.can_run_cash_shift(uuid),
  public.store_open_cash_shift(uuid, bigint), public.store_cash_shift_summary(uuid),
  public.store_close_cash_shift(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.can_run_cash_shift(uuid), public.store_open_cash_shift(uuid, bigint),
  public.store_cash_shift_summary(uuid), public.store_close_cash_shift(uuid, bigint, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): drop function public.store_close_cash_shift(uuid, bigint, text),
--   public.store_cash_shift_summary(uuid), public.store_open_cash_shift(uuid, bigint),
--   public.can_run_cash_shift(uuid), public.cash_shift_totals(uuid, uuid, timestamptz, timestamptz);
--   drop table public.store_cash_shifts;
