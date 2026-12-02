-- Dine-in: the store owner can void an open table bill, with a required reason.
--
-- Once a round is served (completed) the table bill could only be settled, so a guest who left
-- without paying, or rounds entered by mistake, stayed on the board or had to be recorded as paid
-- (wrong revenue). store_void_table_bill cancels the unpaid rounds the owner saw on the bill:
--   - owner only (staff still confirm, serve and settle);
--   - reason required (2-200 characters), kept in orders.store_cancel_reason (202611300002);
--   - like settling, every round passed (the rounds shown on the bill) must still be open: if one
--     was rejected, cancelled or paid meanwhile it fails with "table bill changed"; a round placed
--     after the bill was shown is not passed, so it stays open on the board; sending the same
--     voided bill again changes nothing (double click);
--   - portions come back to stock only for rounds the kitchen had not finished (pending, confirmed,
--     preparing), as store_update_order_status does; ready and served rounds keep theirs, as
--     store_cancel_unfulfilled_order does.
-- record_store_order_event logs each status change.
begin;

create function public.store_void_table_bill(
  p_store_id uuid, p_table_id uuid, p_order_ids uuid[], p_reason text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_requested integer := cardinality(array(select distinct unnest(p_order_ids)));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_open integer;
  v_voided integer;
  v_total bigint;
  v_stock_item record;
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_order_ids is null or v_requested not between 1 and 100 then
    raise exception 'invalid bill' using errcode = '22023';
  end if;
  if char_length(v_reason) not between 2 and 200 then
    raise exception 'invalid cancel reason' using errcode = '22023';
  end if;

  perform 1 from public.orders
  where store_id = p_store_id and id = any (p_order_ids)
  order by id
  for update;

  select count(*), coalesce(sum(total_vnd), 0) into v_open, v_total
  from public.orders
  where store_id = p_store_id and table_id = p_table_id and fulfillment = 'dine_in'
    and id = any (p_order_ids) and status not in ('cancelled', 'rejected') and payment_status <> 'paid';

  if v_open = 0 then
    -- The same bill sent again after it was voided: every round is already cancelled here.
    select count(*) into v_voided from public.orders
    where store_id = p_store_id and table_id = p_table_id and fulfillment = 'dine_in'
      and id = any (p_order_ids) and status = 'cancelled' and payment_status <> 'paid';
    if v_voided = v_requested then
      return jsonb_build_object('orders', 0, 'total_vnd', 0);
    end if;
    raise exception 'table bill changed' using errcode = '22023';
  end if;
  if v_open <> v_requested then
    raise exception 'table bill changed' using errcode = '22023';
  end if;

  -- Restock rounds the kitchen had not finished (same loops as store_update_order_status).
  for v_stock_item in
    select oi.product_id, sum(oi.quantity) as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id and o.store_id = oi.store_id
    where o.store_id = p_store_id and o.id = any (p_order_ids) and o.status in ('pending', 'confirmed', 'preparing')
      and oi.product_id is not null and oi.variant_id is null
    group by oi.product_id
    order by oi.product_id
  loop
    update public.products
    set stock_quantity = least(2147483647::bigint, stock_quantity::bigint + v_stock_item.quantity)::integer
    where id = v_stock_item.product_id and store_id = p_store_id and stock_quantity is not null;
  end loop;
  for v_stock_item in
    select oi.variant_id, sum(oi.quantity) as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id and o.store_id = oi.store_id
    where o.store_id = p_store_id and o.id = any (p_order_ids) and o.status in ('pending', 'confirmed', 'preparing')
      and oi.variant_id is not null
    group by oi.variant_id
    order by oi.variant_id
  loop
    update public.product_variant_drafts set stock_quantity = stock_quantity + v_stock_item.quantity
    where id = v_stock_item.variant_id and store_id = p_store_id;
  end loop;

  update public.orders
  set status = 'cancelled', store_cancel_reason = v_reason
  where store_id = p_store_id and id = any (p_order_ids);

  return jsonb_build_object('orders', v_open, 'total_vnd', v_total);
end;
$$;

revoke all on function public.store_void_table_bill(uuid, uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.store_void_table_bill(uuid, uuid, uuid[], text) to authenticated;

notify pgrst, 'reload schema';
commit;
