-- Once a delivery is handed to its carrier, the carrier alone moves it (decided 2026-12-26: "Khóa hẳn sau
-- khi shipper đi"). Follows 202612260002-0005.
--
-- A "live carrier" is the order's delivery_assignee_id while that person is still a member of the store
-- whose role delivers (orders.deliver). For such an order, nobody else (owner and managers included):
--   * starts it ("Bắt đầu giao") or finishes it ("Giao thành công"): 'delivery assigned to another member'
--     / 'delivery taken by another member';
--   * once it is on its way, changes the carrier ('delivery on its way') or cancels it
--     ('delivery on its way'). Before it leaves, the owner or a manager may still change the carrier
--     or cancel it.
-- The carrier reports a failed delivery themselves: store_cancel_unfulfilled_order now accepts the
-- carrier of an accepted delivery on its way (orders.deliver), with the same reasons as the counter.
-- Not locked, as before: orders nobody was chosen for, and orders whose carrier left the store or
-- does not deliver (counter staff who handed it to an outside driver): the owner or a manager finishes those.
-- Rerunning: safe (create or replace).
begin;

-- The member is in the store and their role delivers. Internal helper.
create or replace function public.store_member_delivers(p_store_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store_id and m.user_id = p_user_id
      and 'orders.deliver' = any (public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
  );
$$;
revoke all on function public.store_member_delivers(uuid, uuid) from public, anon, authenticated;

create or replace function public.store_update_order_status(requested_store_id uuid, requested_order_id uuid, requested_status public.order_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order record; v_found boolean; v_allowed boolean; v_manages boolean; v_other_carrier boolean;
begin
  -- Locked: two members acting on the same delivery are served one after the other.
  select fulfillment::text as fulfillment, payment_method::text as payment_method, payment_status::text as payment_status,
    status::text as status, delivery_assignee_id, delivery_accepted_at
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

  if v_found and v_order.fulfillment = 'delivery' and v_order.status = 'out_for_delivery'
    and v_order.delivery_assignee_id is not null and v_order.delivery_assignee_id <> auth.uid()
    and public.store_member_delivers(requested_store_id, v_order.delivery_assignee_id) then
    -- On its way with its carrier: no other status change by anyone else.
    raise exception '%', case when requested_status = 'completed' then 'delivery taken by another member' else 'delivery on its way' end
      using errcode = '42501';
  end if;

  if v_found and v_order.fulfillment = 'delivery' and requested_status in ('out_for_delivery', 'completed') then
    v_manages := public.store_manages_deliveries(requested_store_id);
    v_other_carrier := v_order.delivery_assignee_id is not null and v_order.delivery_assignee_id <> auth.uid();
    if requested_status = 'out_for_delivery' and v_order.status = 'out_for_delivery' then
      raise exception 'delivery already taken' using errcode = '22023';
    end if;
    -- Chosen for a member who delivers: theirs alone, owner and managers included.
    if v_other_carrier and public.store_member_delivers(requested_store_id, v_order.delivery_assignee_id) then
      raise exception '%', case when requested_status = 'completed' then 'delivery taken by another member' else 'delivery assigned to another member' end
        using errcode = '42501';
    end if;
    -- Its carrier left the store or does not deliver: the owner or a manager finishes it.
    if v_other_carrier and not v_manages then
      raise exception '%', case when requested_status = 'completed' then 'delivery taken by another member' else 'delivery assigned to another member' end
        using errcode = '42501';
    end if;
    -- The chosen carrier answers the dialog first.
    if v_order.delivery_assignee_id = auth.uid() and v_order.delivery_accepted_at is null and not v_manages then
      raise exception 'delivery not accepted' using errcode = '42501';
    end if;
    if requested_status = 'out_for_delivery' and v_order.delivery_assignee_id is null and not v_manages
      and not public.has_store_permission(requested_store_id, 'orders.handover') then
      raise exception 'delivery not assigned' using errcode = '42501';
    end if;
    -- Finished by the owner or a manager for a carrier who is no longer one (left the store, counter
    -- staff with an outside driver): the cash still counts for that person, as before.
    if requested_status = 'completed' and v_order.status = 'out_for_delivery' and v_other_carrier
      and v_order.payment_method = 'cash_on_delivery' and v_order.payment_status <> 'paid' then
      update public.orders set payment_confirmed_by = v_order.delivery_assignee_id
      where id = requested_order_id and store_id = requested_store_id;
    end if;
  end if;

  perform public.store_update_order_status_base(requested_store_id, requested_order_id, requested_status);

  -- Leaving without a chosen carrier (handed to an outside driver at the counter): the member who pressed.
  if v_found and v_order.fulfillment = 'delivery' and requested_status = 'out_for_delivery' and v_order.delivery_assignee_id is null then
    update public.orders set delivery_assignee_id = auth.uid(), delivery_assigned_at = now(), delivery_accepted_at = now()
    where id = requested_order_id and store_id = requested_store_id;
  end if;
end;
$$;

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
  -- On its way with its carrier: the food is with them, the carrier cannot be changed any more.
  if v_order.status = 'out_for_delivery' and v_order.delivery_assignee_id is not null
    and v_order.delivery_assignee_id <> auth.uid()
    and public.store_member_delivers(p_store_id, v_order.delivery_assignee_id) then
    raise exception 'delivery on its way' using errcode = '42501';
  end if;
  if not public.store_member_delivers(p_store_id, p_user_id) then
    raise exception 'member does not deliver' using errcode = '22023';
  end if;
  -- The same member again changes nothing.
  if v_order.delivery_assignee_id is not distinct from p_user_id then
    return jsonb_build_object('changed', false);
  end if;

  v_old_name := case when v_order.delivery_assignee_id is null then null else public.store_member_display_name(v_order.delivery_assignee_id) end;
  v_new_name := public.store_member_display_name(p_user_id);
  -- Choosing oneself needs no answer.
  update public.orders set delivery_assignee_id = p_user_id, delivery_assigned_at = now(),
    delivery_accepted_at = case when p_user_id = auth.uid() then now() end
  where id = p_order_id and store_id = p_store_id;
  insert into public.store_order_events (store_id, order_id, event_type, old_value, new_value, actor_id)
  values (p_store_id, p_order_id, 'delivery', v_old_name, v_new_name, auth.uid());
  return jsonb_build_object('changed', true, 'assignee', v_new_name);
end;
$$;
revoke all on function public.store_reassign_delivery(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.store_reassign_delivery(uuid, uuid, uuid) to authenticated;

-- Cancelling food that is ready but could not be handed over (202611300002, wrapper 202612060001):
-- counter staff as before, except a delivery on its way with its carrier; that carrier may report it.
create or replace function public.store_cancel_unfulfilled_order(requested_store_id uuid, requested_order_id uuid, requested_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order record; v_carrier boolean := false;
begin
  select fulfillment::text as fulfillment, status::text as status, delivery_assignee_id, delivery_accepted_at
  into v_order from public.orders where id = requested_order_id and store_id = requested_store_id
  for update;
  if found and v_order.fulfillment = 'delivery' and v_order.status = 'out_for_delivery' and v_order.delivery_assignee_id is not null then
    if v_order.delivery_assignee_id = auth.uid() then
      v_carrier := v_order.delivery_accepted_at is not null and public.has_store_permission(requested_store_id, 'orders.deliver')
        and public.growdesk_session_is_active();
    elsif public.store_member_delivers(requested_store_id, v_order.delivery_assignee_id) then
      raise exception 'delivery on its way' using errcode = '42501';
    end if;
  end if;
  if not v_carrier and not public.has_store_permission(requested_store_id, 'orders.process') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  perform public.store_cancel_unfulfilled_order_base(requested_store_id, requested_order_id, requested_reason);
end;
$$;
revoke all on function public.store_cancel_unfulfilled_order(uuid, uuid, text) from public, anon;
grant execute on function public.store_cancel_unfulfilled_order(uuid, uuid, text) to authenticated;

commit;

-- Rollback: rerun store_update_order_status and store_reassign_delivery from 202612260004 and
-- store_cancel_unfulfilled_order from 202612060001; then drop function public.store_member_delivers(uuid, uuid).
