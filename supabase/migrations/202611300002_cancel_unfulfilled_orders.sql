-- Orders stuck after the food is made: a pickup order the customer never collects (ready) or a
-- delivery that fails (ready / out_for_delivery). store_update_order_status does not allow
-- cancelling from these states, so the store had no way to close them.
--
-- store_cancel_unfulfilled_order closes such an order as cancelled with a required reason.
-- Portions are NOT returned to stock: the dish was already prepared. Earlier cancellations
-- (pending / confirmed / preparing) keep using store_update_order_status, which does restock.
-- A paid bank transfer then appears in the existing refund flow (store_record_order_refund).
begin;

alter table public.orders
  add column store_cancel_reason text check (store_cancel_reason is null or char_length(store_cancel_reason) between 2 and 200);

comment on column public.orders.store_cancel_reason is
  'Reason the store gave when cancelling an order after the food was ready (no-show, failed delivery).';

create function public.store_cancel_unfulfilled_order(
  requested_store_id uuid,
  requested_order_id uuid,
  requested_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_reason text := trim(coalesce(requested_reason, ''));
begin
  if not (select public.has_store_role(requested_store_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if char_length(v_reason) not between 2 and 200 then
    raise exception 'invalid cancel reason' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where id = requested_order_id and store_id = requested_store_id
  for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if not (
    v_order.status = 'ready'
    or (v_order.status = 'out_for_delivery' and v_order.fulfillment = 'delivery')
  ) then
    raise exception 'invalid order status transition' using errcode = '22023';
  end if;

  -- record_store_order_event logs the status change (and an approved cancellation request).
  update public.orders
  set status = 'cancelled',
      store_cancel_reason = v_reason,
      cancellation_request_status = case
        when cancellation_request_status = 'pending' then 'approved' else cancellation_request_status
      end,
      cancellation_decided_at = case
        when cancellation_request_status = 'pending' then now() else cancellation_decided_at
      end
  where id = requested_order_id;
end;
$$;

revoke all on function public.store_cancel_unfulfilled_order(uuid, uuid, text) from public, anon;
grant execute on function public.store_cancel_unfulfilled_order(uuid, uuid, text) to authenticated;

commit;
