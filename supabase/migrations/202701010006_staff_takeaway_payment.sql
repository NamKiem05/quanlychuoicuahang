-- Gọi món: money for a takeaway taken by staff can be collected as soon as the order is sent.
--
-- Until now a counter takeaway (store_create_staff_order, cash_on_pickup) became paid only when it was
-- handed over (orders_mark_cash_paid_on_completion). Counters usually take the money first.
--
-- 1. store_collect_staff_takeaway: a member with payments.collect marks it paid, in cash or by transfer.
--    The open-shift rule (orders_require_open_cash_shift) applies, and the money counts in that shift.
-- 2. store_request_staff_takeaway_transfer: with SePay connected, gives the order the usual GD reference,
--    so the existing webhook (process_sepay_bank_transfer) marks it paid when the money arrives.
-- Only orders placed by staff for pickup; guest orders keep their own rules. Amounts are read here, never
-- taken from the client. No table or column changes; rerunning is safe.
-- Rollback: drop both functions.
begin;

create or replace function public.store_collect_staff_takeaway(p_store uuid, p_order uuid, p_method text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype;
begin
  if not public.has_store_permission(p_store, 'payments.collect') or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_method is null or p_method not in ('cash', 'bank_transfer') then
    raise exception 'invalid payment method' using errcode = '22023';
  end if;

  select * into v_order from public.orders
  where id = p_order and store_id = p_store and placed_by is not null and fulfillment = 'pickup'
  for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.status in ('cancelled', 'rejected') then
    raise exception 'order is closed' using errcode = '22023';
  end if;
  -- Sent twice (double click), or SePay was first: nothing changes.
  if v_order.payment_status = 'paid' then
    return jsonb_build_object('newly_paid', false, 'total_vnd', v_order.total_vnd);
  end if;

  update public.orders
  set payment_method = case when p_method = 'cash' then 'cash_on_pickup' else 'bank_transfer' end::public.payment_method,
      payment_status = 'paid', payment_confirmed_at = now(), payment_confirmed_by = auth.uid(),
      payment_confirmation_source = 'manual'
  where id = v_order.id;
  return jsonb_build_object('newly_paid', true, 'total_vnd', v_order.total_vnd);
end;
$$;

create or replace function public.store_request_staff_takeaway_transfer(p_store uuid, p_order uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_account public.store_payment_methods%rowtype;
begin
  if not public.has_store_permission(p_store, 'payments.collect') or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  -- Same rule as a table bill (store_request_table_bill_transfer): checked now, the money comes in later.
  if public.has_store_role(p_store, array['staff']::public.store_member_role[])
    and public.merchant_plan_has_feature(p_store, 'cash_shifts')
    and not exists (select 1 from public.store_cash_shifts s where s.store_id = p_store and s.user_id = auth.uid() and s.closed_at is null) then
    raise exception 'cash shift required' using errcode = 'P0001';
  end if;

  select m.* into v_account from public.store_payment_methods m
  join public.store_sepay_webhook_keys k on k.store_id = m.store_id and k.enabled
  where m.store_id = p_store;
  if not found then
    raise exception 'sepay not connected' using errcode = '22023';
  end if;

  select * into v_order from public.orders
  where id = p_order and store_id = p_store and placed_by is not null and fulfillment = 'pickup'
  for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_order.status in ('cancelled', 'rejected') or v_order.payment_status = 'paid' or v_order.total_vnd <= 0 then
    raise exception 'order changed' using errcode = '22023';
  end if;

  -- The same QR again keeps its reference: the guest may already have scanned it.
  if v_order.payment_reference is null or v_order.payment_account_number is distinct from v_account.account_number then
    v_order.payment_reference := 'GD' || upper(encode(extensions.gen_random_bytes(8), 'hex'));
  end if;
  update public.orders
  set payment_method = 'bank_transfer', payment_status = 'awaiting_payment', payment_reference = v_order.payment_reference,
      payment_bank_code = v_account.bank_code, payment_bank_name = v_account.bank_name,
      payment_account_number = v_account.account_number, payment_account_name = v_account.account_name
  where id = v_order.id;
  return jsonb_build_object('payment_reference', v_order.payment_reference, 'amount_vnd', v_order.total_vnd);
end;
$$;

revoke all on function public.store_collect_staff_takeaway(uuid, uuid, text) from public, anon;
revoke all on function public.store_request_staff_takeaway_transfer(uuid, uuid) from public, anon;
grant execute on function public.store_collect_staff_takeaway(uuid, uuid, text) to authenticated;
grant execute on function public.store_request_staff_takeaway_transfer(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
