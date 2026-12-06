-- Store shipper role (decided 2026-12-06), on top of 202612060001_store_staff_roles.sql.
--   shipper  giao hàng  delivery orders only: out for delivery, delivered (collects cash on delivery)
-- New permission orders.deliver (owner, manager, cashier, shipper).
-- Completing a cash order not yet paid records the money (trigger orders_mark_cash_paid_on_completion),
-- so a pickup completed with cash still to collect needs payments.collect (no longer the waiter);
-- a delivery is completed by whoever has orders.deliver (the shipper collects on delivery).
-- The waiter keeps "handed to the driver" (out_for_delivery) for outside drivers.
--
-- Rerunning: safe (constraints are dropped and re-added, functions are replaced).
begin;

do $$
begin
  if to_regprocedure('public.store_update_order_status_base(uuid, uuid, public.order_status)') is null
     or to_regprocedure('public.store_role_permissions(text)') is null then
    raise exception 'Run 202612060001_store_staff_roles.sql first';
  end if;
end;
$$;

-- 1. The role on memberships and invitations ------------------------------------------------------

alter table public.store_members drop constraint store_members_staff_role_check;
alter table public.store_members add constraint store_members_staff_role_check check (
  (role = 'owner' and staff_role is null)
  or (role = 'staff' and staff_role in ('manager', 'cashier', 'waiter', 'kitchen', 'shipper'))
);

-- The check of 202612060001 was declared on the column, so its name was generated: find it.
do $$
declare v_name text;
begin
  for v_name in
    select c.conname from pg_catalog.pg_constraint c
    where c.conrelid = 'public.store_staff_invitations'::regclass and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%staff_role%'
  loop
    execute format('alter table public.store_staff_invitations drop constraint %I', v_name);
  end loop;
end;
$$;
alter table public.store_staff_invitations add constraint store_staff_invitations_staff_role_check
  check (staff_role in ('manager', 'cashier', 'waiter', 'kitchen', 'shipper'));

-- 2. Permissions ---------------------------------------------------------------------------------

create or replace function public.store_role_permissions(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then array['orders.process', 'orders.kitchen', 'orders.handover', 'orders.deliver', 'payments.collect', 'menu.manage', 'marketing.manage', 'reports.view', 'store.settings']
    when 'manager' then array['orders.process', 'orders.kitchen', 'orders.handover', 'orders.deliver', 'payments.collect', 'menu.manage', 'marketing.manage', 'reports.view', 'store.settings']
    when 'cashier' then array['orders.process', 'orders.kitchen', 'orders.handover', 'orders.deliver', 'payments.collect', 'reports.view']
    when 'waiter' then array['orders.process', 'orders.handover']
    when 'kitchen' then array['orders.kitchen']
    when 'shipper' then array['orders.deliver']
    else array[]::text[]
  end;
$$;

-- 3. Inviting and changing roles accept the shipper ------------------------------------------------

create or replace function public.owner_invite_store_staff_as(target_store uuid, target_email text, target_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if target_role is null or target_role not in ('manager', 'cashier', 'waiter', 'kitchen', 'shipper') then
    raise exception 'invalid staff role' using errcode = '22023';
  end if;
  perform public.owner_invite_store_staff(target_store, target_email);
  update public.store_staff_invitations set staff_role = target_role
  where store_id = target_store and lower(email) = lower(trim(target_email)) and status = 'pending';
end;
$$;

create or replace function public.owner_set_store_staff_role(target_store uuid, target_user uuid, target_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(target_store, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if target_role is null or target_role not in ('manager', 'cashier', 'waiter', 'kitchen', 'shipper') then
    raise exception 'invalid staff role' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_store::text, 173));
  update public.store_members set staff_role = target_role
  where store_id = target_store and user_id = target_user and role = 'staff';
  if not found then raise exception 'staff not found' using errcode = 'P0002'; end if;
end;
$$;

-- 4. Order status: the permission follows the step and, for completion, the money ----------------
-- Confirm/reject/cancel = orders.process, start cooking/dish ready = orders.kitchen,
-- handed to a driver = orders.handover or orders.deliver, delivered = orders.deliver,
-- served/picked up = orders.handover (plus payments.collect when that completion records unpaid cash).
-- Same rule as canMoveOrder() in src/lib/store-permissions.ts.
create or replace function public.store_update_order_status(requested_store_id uuid, requested_order_id uuid, requested_status public.order_status)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order record; v_found boolean; v_allowed boolean;
begin
  select fulfillment::text as fulfillment, payment_method::text as payment_method, payment_status::text as payment_status
  into v_order from public.orders where id = requested_order_id and store_id = requested_store_id;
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
  perform public.store_update_order_status_base(requested_store_id, requested_order_id, requested_status);
end;
$$;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): no shipper may remain (update public.store_members set staff_role = 'manager'
-- where staff_role = 'shipper'; same for pending invitations), then re-run sections 1-4 of
-- 202612060001 for these constraints and functions (create or replace instead of create).
