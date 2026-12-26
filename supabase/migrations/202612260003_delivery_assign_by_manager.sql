-- Delivery carrier chosen by the owner or a manager (decided 2026-12-26, replaces self-claiming of 202612260002).
--
-- 1. The owner or a manager picks the carrier while the order waits in "ready" (or changes it while it is
--    "out_for_delivery"): store_reassign_delivery now accepts both. The order stays "ready", reserved for
--    that member, until the carrier presses "Bắt đầu giao".
-- 2. "out_for_delivery" of a delivery:
--    - assigned to someone else: only that member, the owner or a manager ('delivery assigned to another member');
--    - not assigned yet: a shipper cannot take it ('delivery not assigned'); staff who hand over at the
--      counter (orders.handover: cashier, waiter) may still hand it to an outside driver, and become its carrier;
--    - already on its way: 'delivery already taken', as before.
--    The carrier stays the assigned member when the owner or a manager presses it for them.
-- Completing and the cash on delivery keep the rules of 202612260002. Functions only; rerunning: safe.
begin;

create or replace function public.store_update_order_status(requested_store_id uuid, requested_order_id uuid, requested_status public.order_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order record; v_found boolean; v_allowed boolean; v_manages boolean;
begin
  -- Locked: two members acting on the same delivery are served one after the other.
  select fulfillment::text as fulfillment, payment_method::text as payment_method, payment_status::text as payment_status,
    status::text as status, delivery_assignee_id
  into v_order from public.orders where id = requested_order_id and store_id = requested_store_id
  for update;
  v_found := found;
  v_allowed := case
    -- An unknown order is left to the original function, which reports it.
    when not v_found then public.has_store_permission(requested_store_id, 'orders.process')
    when requested_status in ('preparing', 'ready') then public.has_store_permission(requested_store_id, 'orders.kitchen')
    when requested_status = 'out_for_delivery' then public.has_store_permission(requested_store_id, 'orders.handover')
      or public.has_store_permission(requested_store_id, 'orders.deliver')
    when requested_status = 'completed' and v_order.fulfillment = 'delivery' then public.has_store_permission(requested_store_id, 'orders.deliver')
    when requested_status = 'completed' then public.has_store_permission(requested_store_id, 'orders.handover')
      and (v_order.payment_method not in ('cash_on_pickup', 'cash_on_delivery') or v_order.payment_status = 'paid'
        or public.has_store_permission(requested_store_id, 'payments.collect'))
    else public.has_store_permission(requested_store_id, 'orders.process')
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if v_found and v_order.fulfillment = 'delivery' and requested_status in ('out_for_delivery', 'completed') then
    v_manages := public.store_manages_deliveries(requested_store_id);
    if requested_status = 'out_for_delivery' then
      if v_order.status = 'out_for_delivery' then
        raise exception 'delivery already taken' using errcode = '22023';
      end if;
      if v_order.delivery_assignee_id is not null and v_order.delivery_assignee_id <> auth.uid() and not v_manages then
        raise exception 'delivery assigned to another member' using errcode = '42501';
      end if;
      if v_order.delivery_assignee_id is null and not v_manages
        and not public.has_store_permission(requested_store_id, 'orders.handover') then
        raise exception 'delivery not assigned' using errcode = '42501';
      end if;
    elsif v_order.status = 'out_for_delivery' and v_order.delivery_assignee_id is not null
      and v_order.delivery_assignee_id <> auth.uid() then
      -- Delivered (and the cash on delivery): the carrier, else the owner or a manager.
      if not v_manages then
        raise exception 'delivery taken by another member' using errcode = '42501';
      end if;
      -- Finished for the carrier: the cash is in the carrier's hands, so it counts in the carrier's shift
      -- (completing keeps a payment_confirmed_by already set, 202611160001).
      if v_order.payment_method = 'cash_on_delivery' and v_order.payment_status <> 'paid' then
        update public.orders set payment_confirmed_by = v_order.delivery_assignee_id
        where id = requested_order_id and store_id = requested_store_id;
      end if;
    end if;
  end if;

  perform public.store_update_order_status_base(requested_store_id, requested_order_id, requested_status);

  -- Leaving without a chosen carrier (handed to an outside driver at the counter): the member who pressed.
  if v_found and v_order.fulfillment = 'delivery' and requested_status = 'out_for_delivery' and v_order.delivery_assignee_id is null then
    update public.orders set delivery_assignee_id = auth.uid(), delivery_assigned_at = now()
    where id = requested_order_id and store_id = requested_store_id;
  end if;
end;
$$;
revoke all on function public.store_update_order_status(uuid, uuid, public.order_status) from public, anon;
grant execute on function public.store_update_order_status(uuid, uuid, public.order_status) to authenticated;

-- The owner or a manager chooses (or changes) the carrier of a delivery waiting or on its way.
create or replace function public.store_reassign_delivery(p_store_id uuid, p_order_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order record;
  v_old_name text;
  v_new_name text;
begin
  if not public.store_manages_deliveries(p_store_id) or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select fulfillment::text as fulfillment, status::text as status, delivery_assignee_id into v_order
  from public.orders where id = p_order_id and store_id = p_store_id
  for update;
  if not found then raise exception 'order not found' using errcode = 'P0002'; end if;
  if v_order.fulfillment <> 'delivery' or v_order.status not in ('ready', 'out_for_delivery') then
    raise exception 'order is not waiting for delivery' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.store_members m
    where m.store_id = p_store_id and m.user_id = p_user_id
      and 'orders.deliver' = any (public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
  ) then
    raise exception 'member does not deliver' using errcode = '22023';
  end if;
  -- The same member again changes nothing.
  if v_order.delivery_assignee_id is not distinct from p_user_id then
    return jsonb_build_object('changed', false);
  end if;

  v_old_name := case when v_order.delivery_assignee_id is null then null else public.store_member_display_name(v_order.delivery_assignee_id) end;
  v_new_name := public.store_member_display_name(p_user_id);
  update public.orders set delivery_assignee_id = p_user_id, delivery_assigned_at = now()
  where id = p_order_id and store_id = p_store_id;
  insert into public.store_order_events (store_id, order_id, event_type, old_value, new_value, actor_id)
  values (p_store_id, p_order_id, 'delivery', v_old_name, v_new_name, auth.uid());
  return jsonb_build_object('changed', true, 'assignee', v_new_name);
end;
$$;
revoke all on function public.store_reassign_delivery(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.store_reassign_delivery(uuid, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): rerun the two functions as written in 202612260002 (then the same revoke/grant).
