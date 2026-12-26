-- Refund page (/dashboard/refunds), decided 2026-12-26.
--
-- 1. orders.refund_reference + orders.refund_note: when the owner records the refund of a cancelled
--    transfer order, they may add the bank transaction code and a note, to match the bank statement later.
-- 2. store_record_order_refund(store, order, reference, note): same rules as 202611160011 (owner only,
--    cancelled/rejected bank transfer that was paid, full amount, recorded once) plus a live GrowDesk session.
--    The two new arguments default to null, so the old two-argument call keeps working.
-- 3. store_refunds(store, done, from, to, limit, offset): one list for the page, for the owner and managers.
--      done = false: cancelled transfers still to refund (every one, oldest first, no date filter);
--      done = true: refunds recorded, of cancelled orders (orders.refunded_at) and after completion
--      (order_adjustments, Plus/finance), between two Vietnam dates, newest first.
--    Each row carries the total count and amount of the whole selection, for the page summary and paging.
--    Never an e-mail address: the recorder appears by display name.
-- Rerunning: safe (if not exists / drop if exists / create or replace).
begin;

alter table public.orders
  add column if not exists refund_reference text,
  add column if not exists refund_note text;

alter table public.orders drop constraint if exists orders_refund_extra_check;
alter table public.orders add constraint orders_refund_extra_check check (
  (refund_reference is null or (refunded_at is not null and char_length(refund_reference) between 1 and 60))
  and (refund_note is null or (refunded_at is not null and char_length(refund_note) between 1 and 250))
);

drop function if exists public.store_record_order_refund(uuid, uuid);
drop function if exists public.store_record_order_refund(uuid, uuid, text, text);
create function public.store_record_order_refund(
  requested_store_id uuid,
  requested_order_id uuid,
  requested_reference text default null,
  requested_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_reference text := nullif(btrim(coalesce(requested_reference, '')), '');
  v_note text := nullif(btrim(coalesce(requested_note, '')), '');
begin
  if not (select public.has_store_role(requested_store_id, array['owner']::public.store_member_role[]))
    or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if char_length(coalesce(v_reference, '')) > 60 or char_length(coalesce(v_note, '')) > 250 then
    raise exception 'refund details too long' using errcode = '22023';
  end if;
  select * into v_order
  from public.orders
  where id = requested_order_id and store_id = requested_store_id
  for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.payment_method <> 'bank_transfer'
    or v_order.payment_status <> 'paid'
    or v_order.status not in ('cancelled', 'rejected')
    or v_order.total_vnd <= 0 then
    raise exception 'order is not eligible for a refund' using errcode = '22023';
  end if;
  -- Recorded once: pressing again (two tabs, a slow network) changes nothing.
  if v_order.refunded_at is null then
    update public.orders
    set refund_amount_vnd = v_order.total_vnd,
        refunded_at = clock_timestamp(),
        refunded_by = auth.uid(),
        refund_reference = v_reference,
        refund_note = v_note
    where id = v_order.id;
  end if;
end;
$$;
revoke all on function public.store_record_order_refund(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.store_record_order_refund(uuid, uuid, text, text) to authenticated;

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
  kind text,              -- 'cancelled' (whole order, cancelled after a paid transfer) or 'partial' (after completion)
  row_id uuid,            -- the order (cancelled) or the order_adjustments row (partial)
  order_id uuid,
  public_code text,
  customer_name text,
  customer_phone text,
  order_status text,
  total_vnd bigint,
  amount_vnd bigint,
  happened_at timestamptz, -- to refund: when the order was cancelled; done: when the refund was recorded
  recorded_by_name text,
  reference text,
  note text,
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
begin
  if not exists (
      select 1 from public.store_members m
      where m.store_id = p_store and m.user_id = (select auth.uid())
        and (m.role = 'owner' or m.staff_role = 'manager')
        and not public.is_dedicated_platform_account((select auth.uid())))
    or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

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
      count(*) over (), sum(d.total_vnd) over ()::bigint
    from due d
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
    count(*) over (), sum(d.amount_vnd) over ()::bigint
  from done d
  order by d.happened_at desc, d.row_id
  limit v_limit offset v_offset;
end;
$$;
revoke all on function public.store_refunds(uuid, boolean, date, date, integer, integer) from public, anon, authenticated;
grant execute on function public.store_refunds(uuid, boolean, date, date, integer, integer) to authenticated;

create index if not exists orders_store_refunded_at_idx on public.orders (store_id, refunded_at desc)
  where refunded_at is not null;

commit;

-- Rollback (after removing the page):
--   drop function public.store_refunds(uuid, boolean, date, date, integer, integer);
--   drop function public.store_record_order_refund(uuid, uuid, text, text);
--   rerun store_record_order_refund of 202611160011 (with the grants there);
--   alter table public.orders drop constraint orders_refund_extra_check,
--     drop column refund_reference, drop column refund_note;
--   drop index public.orders_store_refunded_at_idx;
