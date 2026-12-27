-- Refund receipts, decided 2026-12-27: every refund the store records needs a photo of the transfer.
--
-- GrowDesk cannot see money leave the store's bank account, so "Hoàn tiền" is the owner's word. From now
-- on that word comes with a photo of the bank transfer, shown to the owner, managers and the customer.
--
-- 1. Bucket store-refund-receipts (private): "<store id>/<uuid>.<webp|jpg|png>". The owner uploads; the
--    owner and managers read; nobody changes a file, and only a file not attached to a refund can be
--    deleted (a failed attempt). The customer sees the photo through a short signed link made on the
--    server after guest_refund_receipts() checked the order code and phone.
-- 2. orders.refund_receipt_path (refund of a cancelled order) and order_adjustments.receipt_path (refund
--    after completion, Plus): one file per refund, never reused. Older refunds keep null.
-- 3. store_record_order_refund(store, order, reference, note, receipt) and
--    finance_record_refund(store, code, amount, reason, key, receipt) require the receipt; the versions
--    without it are dropped, so a refund cannot be recorded without a photo any more.
--    store_record_order_refund now answers whether it recorded (false: already recorded before).
-- 4. store_refunds() and finance_refunds() return the receipt path; guest_refund_receipts() lists the
--    refunds of one order for its customer.
-- Rerunning: safe (if not exists / drop if exists / create or replace / on conflict).
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-refund-receipts', 'store-refund-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.orders add column if not exists refund_receipt_path text;
alter table public.order_adjustments add column if not exists receipt_path text;
create unique index if not exists orders_refund_receipt_path_key on public.orders (refund_receipt_path) where refund_receipt_path is not null;
create unique index if not exists order_adjustments_receipt_path_key on public.order_adjustments (receipt_path) where receipt_path is not null;
alter table public.orders drop constraint if exists orders_refund_receipt_check;
alter table public.orders add constraint orders_refund_receipt_check check (refund_receipt_path is null or refunded_at is not null);

-- Whether a refund already points at the file (storage policies cannot read these tables themselves).
create or replace function public.refund_receipt_in_use(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders o where o.refund_receipt_path = p_path)
    or exists (select 1 from public.order_adjustments a where a.receipt_path = p_path);
$$;
revoke all on function public.refund_receipt_in_use(text) from public, anon;
grant execute on function public.refund_receipt_in_use(text) to authenticated;

-- Who sees refund receipts of a store: the owner and managers, as on /dashboard/refunds.
create or replace function public.refund_receipts_can_view(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store and m.user_id = (select auth.uid())
      and (m.role = 'owner' or m.staff_role = 'manager')
      and not public.is_dedicated_platform_account((select auth.uid())));
$$;
revoke all on function public.refund_receipts_can_view(uuid) from public, anon;
grant execute on function public.refund_receipts_can_view(uuid) to authenticated;

-- A file the owner just uploaded for this store, not attached to any refund yet.
create or replace function public.refund_receipt_usable(p_store uuid, p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_path is not null
    and p_path ~ ('^' || p_store::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$')
    and exists (select 1 from storage.objects so where so.bucket_id = 'store-refund-receipts' and so.name = p_path)
    and not public.refund_receipt_in_use(p_path);
$$;
revoke all on function public.refund_receipt_usable(uuid, text) from public, anon, authenticated;

-- objects.name, not name: inside the subquery on stores, name would be the store name (see 202612230002).
drop policy if exists store_refund_receipts_read on storage.objects;
drop policy if exists store_refund_receipts_insert on storage.objects;
drop policy if exists store_refund_receipts_delete on storage.objects;
create policy store_refund_receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'store-refund-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.refund_receipts_can_view(s.id)));
create policy store_refund_receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-refund-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.has_store_role(s.id, array['owner']::public.store_member_role[])));
create policy store_refund_receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-refund-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.has_store_role(s.id, array['owner']::public.store_member_role[]))
    and not public.refund_receipt_in_use(objects.name));

-- Refund of a cancelled transfer order (rules of 202612260006) with its receipt.
drop function if exists public.store_record_order_refund(uuid, uuid, text, text);
drop function if exists public.store_record_order_refund(uuid, uuid, text, text, text);
create function public.store_record_order_refund(
  requested_store_id uuid,
  requested_order_id uuid,
  requested_reference text,
  requested_note text,
  requested_receipt text
)
returns boolean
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
  -- Recorded once: pressing again (two tabs, a slow network) changes nothing; the caller removes the
  -- file it uploaded for nothing.
  if v_order.refunded_at is not null then
    return false;
  end if;
  if not public.refund_receipt_usable(requested_store_id, requested_receipt) then
    raise exception 'refund receipt required' using errcode = '22023';
  end if;
  update public.orders
  set refund_amount_vnd = v_order.total_vnd,
      refunded_at = clock_timestamp(),
      refunded_by = auth.uid(),
      refund_reference = v_reference,
      refund_note = v_note,
      refund_receipt_path = requested_receipt
  where id = v_order.id;
  return true;
end;
$$;
revoke all on function public.store_record_order_refund(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.store_record_order_refund(uuid, uuid, text, text, text) to authenticated;

-- Refund after completion (rules of 202612230001) with its receipt.
drop function if exists public.finance_record_refund(uuid, text, bigint, text, uuid);
drop function if exists public.finance_record_refund(uuid, text, bigint, text, uuid, text);
create function public.finance_record_refund(p_store uuid, p_order_code text, p_amount bigint, p_reason text, p_key uuid, p_receipt text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders%rowtype;
  v_refunded bigint;
begin
  perform public.finance_require_access(p_store);
  if p_key is null or p_amount is null or p_amount <= 0 or char_length(btrim(coalesce(p_reason, ''))) not between 3 and 250 then
    raise exception 'invalid refund' using errcode = '22023';
  end if;
  select * into o from public.orders
  where store_id = p_store and public_code = upper(btrim(coalesce(p_order_code, '')))
  for update;
  if not found then raise exception 'order not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.order_adjustments a where a.store_id = p_store and a.request_key = p_key) then
    return jsonb_build_object('order_id', o.id, 'duplicate', true);
  end if;
  if o.status <> 'completed' or o.payment_status <> 'paid' then
    raise exception 'order is not completed' using errcode = '22023';
  end if;
  select coalesce(sum(a.amount_vnd), 0) into v_refunded from public.order_adjustments a where a.order_id = o.id and a.kind = 'refund';
  if v_refunded + p_amount > o.total_vnd then
    raise exception 'refund exceeds order total' using errcode = '22023';
  end if;
  if not public.refund_receipt_usable(p_store, p_receipt) then
    raise exception 'refund receipt required' using errcode = '22023';
  end if;
  insert into public.order_adjustments (store_id, order_id, kind, amount_vnd, reason, request_key, created_by, receipt_path)
  values (p_store, o.id, 'refund', p_amount, btrim(p_reason), p_key, auth.uid(), p_receipt);
  insert into public.store_order_events (store_id, order_id, event_type, old_value, new_value, actor_id)
  values (p_store, o.id, 'refund', v_refunded::text, (v_refunded + p_amount)::text, auth.uid());
  perform public.finance_post_order(o.id);
  return jsonb_build_object('order_id', o.id, 'duplicate', false, 'refunded', v_refunded + p_amount);
end;
$$;
revoke all on function public.finance_record_refund(uuid, text, bigint, text, uuid, text) from public, anon, authenticated;
grant execute on function public.finance_record_refund(uuid, text, bigint, text, uuid, text) to authenticated;

-- finance_refunds of 202612230001 plus the receipt path.
create or replace function public.finance_refunds(p_store uuid, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'order_code', o.public_code, 'order_total_vnd', o.total_vnd,
      'amount_vnd', a.amount_vnd, 'reason', a.reason, 'created_at', a.created_at, 'receipt_path', a.receipt_path,
      'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
        left join public.profiles pr on pr.id = u.id where u.id = a.created_by)) order by a.created_at desc), '[]'::jsonb)
    into v_result
  from (select * from public.order_adjustments where store_id = p_store
    order by created_at desc limit least(greatest(coalesce(p_limit, 30), 1), 200)) a
  join public.orders o on o.id = a.order_id;
  return v_result;
end;
$$;
revoke all on function public.finance_refunds(uuid, integer) from public, anon, authenticated;
grant execute on function public.finance_refunds(uuid, integer) to authenticated;

-- The refunds of one order, for its customer (order code + phone, as guest_refund_account). Only paths:
-- the server turns them into short signed links.
create or replace function public.guest_refund_receipts(requested_public_code text, requested_customer_phone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_result jsonb;
begin
  select * into v_order from public.orders o
  where o.public_code = upper(btrim(coalesce(requested_public_code, '')))
    and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = regexp_replace(coalesce(requested_customer_phone, ''), '[^0-9]', '', 'g');
  if not found then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(r order by r->>'recorded_at'), '[]'::jsonb) into v_result
  from (
    select jsonb_build_object('kind', 'cancelled', 'amount_vnd', v_order.refund_amount_vnd, 'recorded_at', v_order.refunded_at,
      'receipt_path', v_order.refund_receipt_path) as r
    where v_order.refunded_at is not null
    union all
    select jsonb_build_object('kind', 'partial', 'amount_vnd', a.amount_vnd, 'recorded_at', a.created_at, 'receipt_path', a.receipt_path)
    from public.order_adjustments a
    where a.order_id = v_order.id and a.store_id = v_order.store_id and a.kind = 'refund'
  ) refunds;
  return v_result;
end;
$$;
revoke all on function public.guest_refund_receipts(text, text) from public;
grant execute on function public.guest_refund_receipts(text, text) to anon, authenticated;

-- store_refunds of 202612270001 plus the receipt path.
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
  receipt_path text,       -- photo of the refund transfer (202612270002), null before it was required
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
      a.holder_name, a.bank_code, case when v_owner then a.account_number end, a.account_last4, null::text,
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
      o.refunded_at as happened_at, o.refunded_by as recorded_by, o.refund_reference as reference, o.refund_note as note,
      o.refund_receipt_path as receipt_path
    from public.orders o
    where o.store_id = p_store and o.refunded_at is not null
      and o.refunded_at >= v_from and o.refunded_at < v_to
    union all
    select 'partial', a.id, o.id, o.public_code, o.customer_name, o.customer_phone,
      o.status::text, o.total_vnd::bigint, a.amount_vnd::bigint, a.created_at, a.created_by, null, a.reason, a.receipt_path
    from public.order_adjustments a
    join public.orders o on o.id = a.order_id and o.store_id = a.store_id
    where a.store_id = p_store and a.kind = 'refund'
      and a.created_at >= v_from and a.created_at < v_to
  )
  select d.kind, d.row_id, d.order_id, d.public_code, d.customer_name, d.customer_phone, d.order_status,
    d.total_vnd, d.amount_vnd, d.happened_at,
    case when d.recorded_by is null then null else public.store_member_display_name(d.recorded_by) end,
    d.reference, d.note,
    ra.holder_name, ra.bank_code, null::text, ra.account_last4, d.receipt_path,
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

-- Rollback (by hand): restore store_record_order_refund(uuid, uuid, text, text) and
-- finance_record_refund(uuid, text, bigint, text, uuid) from 202612260006 / 202612230001, store_refunds
-- and finance_refunds from 202612270001 / 202612230001; drop guest_refund_receipts, refund_receipt_usable,
-- refund_receipts_can_view, refund_receipt_in_use, the three store_refund_receipts_* policies, the two
-- columns with their indexes and check; empty and delete the bucket store-refund-receipts.
