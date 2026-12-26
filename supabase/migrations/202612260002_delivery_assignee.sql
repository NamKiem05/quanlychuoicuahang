-- Delivery orders get the member who takes them (decided 2026-12-26).
--
-- Until now every member with orders.deliver saw the same delivery orders and any of them could mark
-- any order delivered, which also records the cash collected on delivery in their own shift. With two
-- shippers, both could leave with one order, and the money of an order carried by one could land in
-- the other's shift.
--
-- 1. orders.delivery_assignee_id: set when an order goes from "ready" to "out_for_delivery", to the
--    member who did it (a shipper taking it, or a cashier or waiter handing it to an outside driver).
--    The order row is locked: of two members pressing at once, the second gets 'delivery already taken'.
-- 2. "Delivered" (and the cash on delivery with it) is for the member who took the order, the owner or a
--    manager. An order already on its way before this migration (no assignee) stays as before.
--    When the owner or a manager finishes it for the carrier, the cash on delivery still counts in the
--    carrier's shift (payment_confirmed_by = carrier), since the carrier holds the money.
-- 3. store_reassign_delivery: the owner or a manager hands an order on its way to another member who
--    delivers; recorded in the order history (event 'delivery', names at that time).
-- 4. store_delivery_staff: names of the members who deliver, for the board and the reassign menu.
-- Clients cannot update orders directly (no UPDATE grant), so the assignee is set only here.
-- Needs 202612060002 (orders.deliver, the store_update_order_status wrapper). Rerunning: not safe
-- (add column); see the rollback at the end.
begin;

alter table public.orders
  add column delivery_assignee_id uuid references auth.users (id) on delete set null,
  add column delivery_assigned_at timestamptz;
create index orders_store_delivery_assignee_idx on public.orders (store_id, delivery_assignee_id)
  where status = 'out_for_delivery';

alter table public.store_order_events drop constraint store_order_events_event_type_check;
alter table public.store_order_events add constraint store_order_events_event_type_check
  check (event_type in ('status', 'payment', 'cancellation', 'refund', 'delivery'));

-- Owner or manager of the store (who may hand a delivery to someone else or finish it for them).
create function public.store_manages_deliveries(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = p_store_id and m.user_id = (select auth.uid())
      and not public.is_dedicated_platform_account((select auth.uid()))
      and (m.role = 'owner' or m.staff_role = 'manager')
  );
$$;
revoke all on function public.store_manages_deliveries(uuid) from public, anon, authenticated;

-- A member's name as colleagues see it: never the e-mail address.
create function public.store_member_display_name(p_user_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''), 'Nhân viên')
  from auth.users u left join public.profiles p on p.id = u.id
  where u.id = p_user_id;
$$;
revoke all on function public.store_member_display_name(uuid) from public, anon, authenticated;

-- Same rules as 202612060002 for who may move an order, plus who took a delivery.
create or replace function public.store_update_order_status(requested_store_id uuid, requested_order_id uuid, requested_status public.order_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order record; v_found boolean; v_allowed boolean;
begin
  -- Locked: two members taking the same delivery are served one after the other.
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

  if v_found and v_order.fulfillment = 'delivery' then
    if requested_status = 'out_for_delivery' and v_order.status = 'out_for_delivery' then
      raise exception 'delivery already taken' using errcode = '22023';
    end if;
    -- Delivered (and the cash on delivery): the member who took it, else the owner or a manager.
    if requested_status = 'completed' and v_order.status = 'out_for_delivery'
      and v_order.delivery_assignee_id is not null and v_order.delivery_assignee_id <> auth.uid()
      and not public.store_manages_deliveries(requested_store_id) then
      raise exception 'delivery taken by another member' using errcode = '42501';
    end if;
    -- The owner or a manager finishing it for the carrier: the cash on delivery is in the carrier's
    -- hands, so it counts in the carrier's shift. Completing keeps a payment_confirmed_by already set
    -- (202611160001), and the shift check (202612130003) then applies to nobody pressing the button.
    if requested_status = 'completed' and v_order.status = 'out_for_delivery'
      and v_order.delivery_assignee_id is not null and v_order.delivery_assignee_id <> auth.uid()
      and v_order.payment_method = 'cash_on_delivery' and v_order.payment_status <> 'paid' then
      update public.orders set payment_confirmed_by = v_order.delivery_assignee_id
      where id = requested_order_id and store_id = requested_store_id;
    end if;
  end if;

  perform public.store_update_order_status_base(requested_store_id, requested_order_id, requested_status);

  if v_found and v_order.fulfillment = 'delivery' and requested_status = 'out_for_delivery' then
    update public.orders set delivery_assignee_id = auth.uid(), delivery_assigned_at = now()
    where id = requested_order_id and store_id = requested_store_id;
  end if;
end;
$$;
revoke all on function public.store_update_order_status(uuid, uuid, public.order_status) from public, anon;
grant execute on function public.store_update_order_status(uuid, uuid, public.order_status) to authenticated;

-- The owner or a manager hands an order on its way to another member who delivers.
create function public.store_reassign_delivery(p_store_id uuid, p_order_id uuid, p_user_id uuid)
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
  if v_order.fulfillment <> 'delivery' or v_order.status <> 'out_for_delivery' then
    raise exception 'order is not on its way' using errcode = '22023';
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

-- Members who deliver, with the name colleagues see; for members who handle orders.
create function public.store_delivery_staff(p_store_id uuid)
returns table (user_id uuid, display_name text, staff_role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, public.store_member_display_name(m.user_id), case when m.role = 'owner' then 'owner' else m.staff_role end
  from public.store_members m
  where m.store_id = p_store_id
    and 'orders.deliver' = any (public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
    and (public.has_store_permission(p_store_id, 'orders.deliver') or public.has_store_permission(p_store_id, 'orders.process'))
    and public.growdesk_session_is_active()
  order by m.role, m.created_at, m.user_id;
$$;
revoke all on function public.store_delivery_staff(uuid) from public, anon, authenticated;
grant execute on function public.store_delivery_staff(uuid) to authenticated;

-- The customer's feed (202612160002) lists every event of their orders; a change of delivery member
-- is the store's own business and carries staff names, so it stays out. Otherwise unchanged.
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
    where e.event_type <> 'delivery'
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
--   drop function public.store_delivery_staff(uuid), public.store_reassign_delivery(uuid, uuid, uuid);
--   create or replace store_update_order_status from 202612060002 (then the same revoke/grant);
--   create or replace customer_notifications from 202612160002;
--   drop function public.store_member_display_name(uuid), public.store_manages_deliveries(uuid);
--   delete from public.store_order_events where event_type = 'delivery';
--   restore store_order_events_event_type_check without 'delivery';
--   drop index public.orders_store_delivery_assignee_idx;
--   alter table public.orders drop column delivery_assigned_at, drop column delivery_assignee_id;
