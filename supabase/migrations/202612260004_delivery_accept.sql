-- The chosen carrier accepts or turns down a delivery (decided 2026-12-26, after 202612260003).
--
-- When the owner or a manager chooses a carrier, the carrier's board opens the order in a dialog with two
-- choices only: "Nhận đơn" (accept) or "Hủy" (turn it down). Turning it down never cancels the order: it
-- goes back to "no carrier" for the owner or a manager to choose someone else, and they are told.
-- 1. orders.delivery_accepted_at: set when the carrier accepts; cleared whenever the carrier changes.
-- 2. store_respond_delivery(store, order, accept): only the chosen carrier, while the order waits or is on
--    its way and is not answered yet. Recorded as events 'delivery_accepted' / 'delivery_declined' (name).
-- 3. store_update_order_status: a carrier who has not accepted cannot start or finish the order
--    ('delivery not accepted'); the owner or a manager still can. Counter staff handing an unchosen order
--    to an outside driver become its carrier, accepted at once.
-- 4. The customer's feed leaves out every delivery event (staff names).
-- Rerunning: not safe (add column); see the rollback at the end.
begin;

alter table public.orders add column delivery_accepted_at timestamptz;
-- Orders already given to a carrier before this migration count as accepted (nobody will be asked).
update public.orders set delivery_accepted_at = coalesce(delivery_assigned_at, now())
where delivery_assignee_id is not null and status in ('ready', 'out_for_delivery');

alter table public.store_order_events drop constraint store_order_events_event_type_check;
alter table public.store_order_events add constraint store_order_events_event_type_check
  check (event_type in ('status', 'payment', 'cancellation', 'refund', 'delivery', 'delivery_accepted', 'delivery_declined'));

create or replace function public.store_update_order_status(requested_store_id uuid, requested_order_id uuid, requested_status public.order_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order record; v_found boolean; v_allowed boolean; v_manages boolean;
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

  if v_found and v_order.fulfillment = 'delivery' and requested_status in ('out_for_delivery', 'completed') then
    v_manages := public.store_manages_deliveries(requested_store_id);
    if requested_status = 'out_for_delivery' and v_order.status = 'out_for_delivery' then
      raise exception 'delivery already taken' using errcode = '22023';
    end if;
    if v_order.delivery_assignee_id is not null and v_order.delivery_assignee_id <> auth.uid() and not v_manages then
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
    -- Finished for the carrier: the cash is in the carrier's hands, so it counts in the carrier's shift
    -- (completing keeps a payment_confirmed_by already set, 202611160001).
    if requested_status = 'completed' and v_order.status = 'out_for_delivery'
      and v_order.delivery_assignee_id is not null and v_order.delivery_assignee_id <> auth.uid()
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
revoke all on function public.store_update_order_status(uuid, uuid, public.order_status) from public, anon;
grant execute on function public.store_update_order_status(uuid, uuid, public.order_status) to authenticated;

-- As in 202612260003, and a new carrier has to accept again.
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

-- The chosen carrier accepts the delivery or turns it down (it then waits for another carrier).
create function public.store_respond_delivery(p_store_id uuid, p_order_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order record;
  v_name text;
begin
  if p_accept is null or not public.has_store_permission(p_store_id, 'orders.deliver') or not public.growdesk_session_is_active() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select fulfillment::text as fulfillment, status::text as status, delivery_assignee_id, delivery_accepted_at into v_order
  from public.orders where id = p_order_id and store_id = p_store_id
  for update;
  if not found then raise exception 'order not found' using errcode = 'P0002'; end if;
  if v_order.delivery_assignee_id is distinct from auth.uid() then
    raise exception 'delivery not offered to this member' using errcode = '42501';
  end if;
  if v_order.fulfillment <> 'delivery' or v_order.status not in ('ready', 'out_for_delivery') then
    raise exception 'order is not waiting for delivery' using errcode = '22023';
  end if;
  -- Answered already (a second tap, another tab): nothing changes.
  if v_order.delivery_accepted_at is not null then
    return jsonb_build_object('changed', false, 'accepted', true);
  end if;

  v_name := public.store_member_display_name(auth.uid());
  if p_accept then
    update public.orders set delivery_accepted_at = now() where id = p_order_id and store_id = p_store_id;
  else
    update public.orders set delivery_assignee_id = null, delivery_assigned_at = null, delivery_accepted_at = null
    where id = p_order_id and store_id = p_store_id;
  end if;
  insert into public.store_order_events (store_id, order_id, event_type, old_value, new_value, actor_id)
  values (p_store_id, p_order_id, case when p_accept then 'delivery_accepted' else 'delivery_declined' end, null, v_name, auth.uid());
  return jsonb_build_object('changed', true, 'accepted', p_accept);
end;
$$;
revoke all on function public.store_respond_delivery(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.store_respond_delivery(uuid, uuid, boolean) to authenticated;

-- The customer's feed (as in 202612260002) leaves out every delivery event.
create or replace function public.customer_notifications(requested_limit integer default 50)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select o.id, o.store_id, o.public_code, o.created_at, s.name as store_name, s.slug as store_slug,
      s.logo_url as store_logo
    from public.orders o
    join public.stores s on s.id = o.store_id
    where auth.uid() is not null
      and o.customer_user_id = auth.uid()
      and o.created_at > now() - interval '60 days'
  ),
  feed as (
    select 'e' || e.id::text as id, e.event_type as kind, e.new_value as value, e.created_at,
      m.id as order_id, m.public_code, m.store_name, m.store_slug, m.store_logo
    from public.store_order_events e
    join mine m on m.id = e.order_id and m.store_id = e.store_id
    where e.event_type not in ('delivery', 'delivery_accepted', 'delivery_declined')
    union all
    select 'o' || m.id::text, 'placed', null, m.created_at,
      m.id, m.public_code, m.store_name, m.store_slug, m.store_logo
    from mine m
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'kind', f.kind, 'value', f.value, 'created_at', f.created_at,
    'order_id', f.order_id, 'public_code', f.public_code,
    'store_name', f.store_name, 'store_slug', f.store_slug, 'store_logo', f.store_logo
  ) order by f.created_at desc, f.id desc), '[]'::jsonb)
  from (
    select * from feed
    order by created_at desc, id desc
    limit greatest(1, least(coalesce(requested_limit, 50), 100))
  ) f;
$$;
revoke all on function public.customer_notifications(integer) from public, anon, authenticated;
grant execute on function public.customer_notifications(integer) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand, in this order):
--   drop function public.store_respond_delivery(uuid, uuid, boolean);
--   rerun store_update_order_status and store_reassign_delivery from 202612260003, customer_notifications from 202612260002;
--   delete from public.store_order_events where event_type in ('delivery_accepted', 'delivery_declined');
--   restore store_order_events_event_type_check without those two;
--   alter table public.orders drop column delivery_accepted_at;
