-- Store staff roles (decided 2026-12-06): every staff member of a store has one fixed role.
--   manager  quản lý    everything staff could do before this migration
--   cashier  thu ngân   orders, kitchen steps, handover, collect money, revenue
--   waiter   phục vụ    confirm/reject orders, mark served/handed over; no money
--   kitchen  bếp        kitchen steps only (start cooking, dish ready)
-- The owner keeps full access; owner-only checks (has_store_role(..., 'owner')) are unchanged.
-- Existing staff become managers, so nobody loses access when this runs.
--
-- Enforcement in the database:
--   * store_role_permissions(role) is the single source of truth, read by has_store_permission()
--     and my_store_access() (the app uses the latter to show pages and buttons).
--   * Order/payment/menu functions are wrapped: the original is renamed *_base (no longer callable
--     by clients) and a function with the original name checks the permission, then calls it, so
--     the business logic of the original stays exactly as it was.
--   * Writes to the menu, promotions and reviews get RESTRICTIVE policies (ANDed with the existing
--     ones); reading stays as before. Every member still reads orders: they are needed to work them.
--
-- Rerunning: not idempotent (the renames). Apply once, after 202612040005_store_day_report.sql.
begin;

-- 1. Roles on memberships and invitations -------------------------------------------------------

alter table public.store_members add column staff_role text;
update public.store_members set staff_role = 'manager' where role = 'staff';
alter table public.store_members add constraint store_members_staff_role_check check (
  (role = 'owner' and staff_role is null)
  or (role = 'staff' and staff_role in ('manager', 'cashier', 'waiter', 'kitchen'))
);

alter table public.store_staff_invitations add column staff_role text not null default 'manager'
  check (staff_role in ('manager', 'cashier', 'waiter', 'kitchen'));

-- 2. Permissions -------------------------------------------------------------------------------

/** Permissions of a role. 'owner' gets every store permission (owner-only actions stay separate). */
create function public.store_role_permissions(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then array['orders.process', 'orders.kitchen', 'orders.handover', 'payments.collect', 'menu.manage', 'marketing.manage', 'reports.view', 'store.settings']
    when 'manager' then array['orders.process', 'orders.kitchen', 'orders.handover', 'payments.collect', 'menu.manage', 'marketing.manage', 'reports.view', 'store.settings']
    when 'cashier' then array['orders.process', 'orders.kitchen', 'orders.handover', 'payments.collect', 'reports.view']
    when 'waiter' then array['orders.process', 'orders.handover']
    when 'kitchen' then array['orders.kitchen']
    else array[]::text[]
  end;
$$;

/** The caller's role and permissions in a store (empty when not a member or a platform account). */
create function public.my_store_access(target_store uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object(
      'role', m.role,
      'staff_role', m.staff_role,
      'permissions', to_jsonb(public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
    )
    from public.store_members m
    where m.store_id = target_store and m.user_id = (select auth.uid())
      and not public.is_dedicated_platform_account((select auth.uid()))
  ), jsonb_build_object('role', null, 'staff_role', null, 'permissions', '[]'::jsonb));
$$;

create function public.has_store_permission(target_store uuid, permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members m
    where m.store_id = target_store and m.user_id = (select auth.uid())
      and not public.is_dedicated_platform_account((select auth.uid()))
      and permission = any (public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end))
  );
$$;

/** Storage paths start with the store id; a malformed path is refused instead of failing the cast. */
create function public.has_store_folder_permission(object_name text, permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when (storage.foldername(object_name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.has_store_permission((storage.foldername(object_name))[1]::uuid, permission)
    else false
  end;
$$;

revoke all on function public.store_role_permissions(text), public.my_store_access(uuid),
  public.has_store_permission(uuid, text), public.has_store_folder_permission(text, text) from public, anon;
grant execute on function public.store_role_permissions(text), public.my_store_access(uuid),
  public.has_store_permission(uuid, text), public.has_store_folder_permission(text, text) to authenticated;

-- 3. Inviting with a role, accepting, changing a role ------------------------------------------

/** Same checks as owner_invite_store_staff (owner, email, plan limit), then records the role. */
create function public.owner_invite_store_staff_as(target_store uuid, target_email text, target_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if target_role is null or target_role not in ('manager', 'cashier', 'waiter', 'kitchen') then
    raise exception 'invalid staff role' using errcode = '22023';
  end if;
  perform public.owner_invite_store_staff(target_store, target_email);
  update public.store_staff_invitations set staff_role = target_role
  where store_id = target_store and lower(email) = lower(trim(target_email)) and status = 'pending';
end;
$$;

/** The owner changes the role of a staff member (not of the owner). */
create function public.owner_set_store_staff_role(target_store uuid, target_user uuid, target_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(target_store, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if target_role is null or target_role not in ('manager', 'cashier', 'waiter', 'kitchen') then
    raise exception 'invalid staff role' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_store::text, 173));
  update public.store_members set staff_role = target_role
  where store_id = target_store and user_id = target_user and role = 'staff';
  if not found then raise exception 'staff not found' using errcode = 'P0002'; end if;
end;
$$;

-- As in 202611180027, plus the role of the invitation on the new membership.
create or replace function public.respond_store_staff_invitation(invite_id uuid, accept_invitation boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare invitation public.store_staff_invitations%rowtype; user_email text; target_store uuid;
begin
  if auth.uid() is null or accept_invitation is null or public.is_dedicated_platform_account(auth.uid()) then raise exception 'not authorized' using errcode = '42501'; end if;
  select lower(email) into user_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  select store_id into target_store from public.store_staff_invitations where id = invite_id;
  if target_store is null then raise exception 'invitation unavailable' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_store::text, 173));
  select * into invitation from public.store_staff_invitations where id = invite_id for update;
  if not found or user_email is null or user_email <> lower(invitation.email) or invitation.status <> 'pending' or invitation.expires_at <= now() then raise exception 'invitation unavailable' using errcode = '22023'; end if;
  if accept_invitation then
    insert into public.store_members(store_id, user_id, role, staff_role) values(invitation.store_id, auth.uid(), 'staff', invitation.staff_role) on conflict (store_id, user_id) do nothing;
  end if;
  update public.store_staff_invitations set status = case when accept_invitation then 'accepted' else 'declined' end, responded_at = now() where id = invite_id;
end;
$$;

revoke all on function public.owner_invite_store_staff_as(uuid, text, text), public.owner_set_store_staff_role(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.owner_invite_store_staff_as(uuid, text, text), public.owner_set_store_staff_role(uuid, uuid, text) to authenticated;

-- 4. Wrapped functions ---------------------------------------------------------------------------

-- Order status: the permission follows the step. Confirm/reject/cancel = orders.process,
-- start cooking/dish ready = orders.kitchen, served/handed to the driver/delivered = orders.handover.
alter function public.store_update_order_status(uuid, uuid, public.order_status) rename to store_update_order_status_base;
create function public.store_update_order_status(requested_store_id uuid, requested_order_id uuid, requested_status public.order_status)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_permission(requested_store_id, case
      when requested_status in ('preparing', 'ready') then 'orders.kitchen'
      when requested_status in ('completed', 'out_for_delivery') then 'orders.handover'
      else 'orders.process' end) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  perform public.store_update_order_status_base(requested_store_id, requested_order_id, requested_status);
end;
$$;

alter function public.store_set_pickup_ready_estimate(uuid, uuid, integer, boolean) rename to store_set_pickup_ready_estimate_base;
create function public.store_set_pickup_ready_estimate(requested_store_id uuid, requested_order_id uuid, requested_minutes integer, confirm_order boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_permission(requested_store_id, 'orders.process') then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.store_set_pickup_ready_estimate_base(requested_store_id, requested_order_id, requested_minutes, confirm_order);
end;
$$;

alter function public.store_decide_order_cancellation(uuid, uuid, boolean) rename to store_decide_order_cancellation_base;
create function public.store_decide_order_cancellation(requested_store_id uuid, requested_order_id uuid, accept_request boolean)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_permission(requested_store_id, 'orders.process') then raise exception 'not authorized' using errcode = '42501'; end if;
  return public.store_decide_order_cancellation_base(requested_store_id, requested_order_id, accept_request);
end;
$$;

alter function public.store_cancel_unfulfilled_order(uuid, uuid, text) rename to store_cancel_unfulfilled_order_base;
create function public.store_cancel_unfulfilled_order(requested_store_id uuid, requested_order_id uuid, requested_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_permission(requested_store_id, 'orders.process') then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.store_cancel_unfulfilled_order_base(requested_store_id, requested_order_id, requested_reason);
end;
$$;

-- Money: confirming a bank transfer and settling a table bill.
alter function public.store_confirm_order_payment(uuid, uuid) rename to store_confirm_order_payment_base;
create function public.store_confirm_order_payment(requested_store_id uuid, requested_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_permission(requested_store_id, 'payments.collect') then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.store_confirm_order_payment_base(requested_store_id, requested_order_id);
end;
$$;

alter function public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text) rename to store_settle_table_bill_paid_with_base;
create function public.store_settle_table_bill_paid_with(p_store_id uuid, p_table_id uuid, p_order_ids uuid[], p_counter_method text, p_promotion_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_permission(p_store_id, 'payments.collect') then raise exception 'not authorized' using errcode = '42501'; end if;
  return public.store_settle_table_bill_paid_with_base(p_store_id, p_table_id, p_order_ids, p_counter_method, p_promotion_code);
end;
$$;
-- The former entry point stays internal (already so since 202612040005).
revoke execute on function public.store_settle_table_bill(uuid, uuid, uuid[], text) from public, anon, authenticated;

-- Menu: option groups (store taken from the product / group) and stock adjustments.
alter function public.store_save_product_option_group(uuid, uuid, text, text, boolean, jsonb) rename to store_save_product_option_group_base;
create function public.store_save_product_option_group(requested_product_id uuid, requested_group_id uuid, requested_name text, requested_selection_mode text, requested_required boolean, requested_options jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select store_id into v_store from public.products where id = requested_product_id;
  -- An unknown product is left to the original function, which reports it.
  if v_store is not null and not public.has_store_permission(v_store, 'menu.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  return public.store_save_product_option_group_base(requested_product_id, requested_group_id, requested_name, requested_selection_mode, requested_required, requested_options);
end;
$$;

alter function public.store_delete_product_option_group(uuid) rename to store_delete_product_option_group_base;
create function public.store_delete_product_option_group(requested_group_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select store_id into v_store from public.product_option_groups where id = requested_group_id;
  if v_store is not null and not public.has_store_permission(v_store, 'menu.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.store_delete_product_option_group_base(requested_group_id);
end;
$$;

alter function public.adjust_inventory(uuid, uuid, uuid, integer, integer, text) rename to adjust_inventory_base;
create function public.adjust_inventory(target_store uuid, target_product uuid, target_variant uuid, expected_stock integer, new_stock integer, reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_permission(target_store, 'menu.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.adjust_inventory_base(target_store, target_product, target_variant, expected_stock, new_stock, reason);
end;
$$;

-- The originals keep their logic but are only reachable through the wrappers.
revoke all on function
  public.store_update_order_status_base(uuid, uuid, public.order_status),
  public.store_set_pickup_ready_estimate_base(uuid, uuid, integer, boolean),
  public.store_decide_order_cancellation_base(uuid, uuid, boolean),
  public.store_cancel_unfulfilled_order_base(uuid, uuid, text),
  public.store_confirm_order_payment_base(uuid, uuid),
  public.store_settle_table_bill_paid_with_base(uuid, uuid, uuid[], text, text),
  public.store_save_product_option_group_base(uuid, uuid, text, text, boolean, jsonb),
  public.store_delete_product_option_group_base(uuid),
  public.adjust_inventory_base(uuid, uuid, uuid, integer, integer, text)
from public, anon, authenticated;

revoke all on function
  public.store_update_order_status(uuid, uuid, public.order_status),
  public.store_set_pickup_ready_estimate(uuid, uuid, integer, boolean),
  public.store_decide_order_cancellation(uuid, uuid, boolean),
  public.store_cancel_unfulfilled_order(uuid, uuid, text),
  public.store_confirm_order_payment(uuid, uuid),
  public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text),
  public.store_save_product_option_group(uuid, uuid, text, text, boolean, jsonb),
  public.store_delete_product_option_group(uuid),
  public.adjust_inventory(uuid, uuid, uuid, integer, integer, text)
from public, anon;
grant execute on function
  public.store_update_order_status(uuid, uuid, public.order_status),
  public.store_set_pickup_ready_estimate(uuid, uuid, integer, boolean),
  public.store_decide_order_cancellation(uuid, uuid, boolean),
  public.store_cancel_unfulfilled_order(uuid, uuid, text),
  public.store_confirm_order_payment(uuid, uuid),
  public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text),
  public.store_save_product_option_group(uuid, uuid, text, text, boolean, jsonb),
  public.store_delete_product_option_group(uuid),
  public.adjust_inventory(uuid, uuid, uuid, integer, integer, text)
to authenticated;

-- 5. Restrictive write policies -------------------------------------------------------------------
-- ANDed with the existing permissive policies; platform admins keep the access they had.

create policy categories_write_menu_permission on public.categories as restrictive for insert to authenticated
  with check ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'));
create policy categories_update_menu_permission on public.categories as restrictive for update to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'))
  with check ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'));
create policy categories_delete_menu_permission on public.categories as restrictive for delete to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'));

create policy products_write_menu_permission on public.products as restrictive for insert to authenticated
  with check ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'));
create policy products_update_menu_permission on public.products as restrictive for update to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'))
  with check ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'));
create policy products_delete_menu_permission on public.products as restrictive for delete to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'menu.manage'));

create policy variants_write_menu_permission on public.product_variant_drafts as restrictive for insert to authenticated
  with check (public.has_store_permission(store_id, 'menu.manage'));
create policy variants_update_menu_permission on public.product_variant_drafts as restrictive for update to authenticated
  using (public.has_store_permission(store_id, 'menu.manage'))
  with check (public.has_store_permission(store_id, 'menu.manage'));
create policy variants_delete_menu_permission on public.product_variant_drafts as restrictive for delete to authenticated
  using (public.has_store_permission(store_id, 'menu.manage'));

create policy promotions_write_marketing_permission on public.store_promotions as restrictive for insert to authenticated
  with check ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'marketing.manage'));
create policy promotions_update_marketing_permission on public.store_promotions as restrictive for update to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'marketing.manage'))
  with check ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'marketing.manage'));
create policy promotions_delete_marketing_permission on public.store_promotions as restrictive for delete to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'marketing.manage'));

-- Only the store's own action on reviews (publishing / hiding) is narrowed.
create policy reviews_update_marketing_permission on public.reviews as restrictive for update to authenticated
  using ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'marketing.manage'))
  with check ((select public.is_platform_admin()) or public.has_store_permission(store_id, 'marketing.manage'));

-- Dish photos (product-images also holds the logo and banner, which only the owner changes, and the
-- owner has menu.manage). Other buckets are not touched: the CASE returns true for them.
create policy product_images_insert_menu_permission on storage.objects as restrictive for insert to authenticated
  with check (case when bucket_id = 'product-images' then public.has_store_folder_permission(name, 'menu.manage') else true end);
create policy product_images_delete_menu_permission on storage.objects as restrictive for delete to authenticated
  using (case when bucket_id = 'product-images' then public.has_store_folder_permission(name, 'menu.manage') else true end);

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand, in this order):
--   drop the policies of section 5;
--   for each wrapped function: drop function public.<name>(<args>); alter function public.<name>_base(<args>) rename to <name>;
--     then grant execute on function public.<name>(<args>) to authenticated;
--   create or replace respond_store_staff_invitation from 202611180027;
--   drop function public.owner_set_store_staff_role(uuid, uuid, text), public.owner_invite_store_staff_as(uuid, text, text),
--     public.has_store_folder_permission(text, text), public.has_store_permission(uuid, text), public.my_store_access(uuid),
--     public.store_role_permissions(text);
--   alter table public.store_staff_invitations drop column staff_role;
--   alter table public.store_members drop constraint store_members_staff_role_check, drop column staff_role;
