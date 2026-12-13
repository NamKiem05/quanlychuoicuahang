-- Kitchen and delivery staff no longer read the store's whole order history.
--
-- Until now every store member could read every order of the store, with the customer's phone and
-- address. Members who process orders or take money (owner, manager, cashier, waiter) keep that.
-- Members whose role is only the kitchen or only delivery now read:
--   * kitchen: orders still in progress, and any order placed in the last 24 hours (so a ticket
--     cancelled at the counter still reaches the kitchen screen as a change);
--   * delivery: the same, for delivery orders only;
--   * anyone: the orders whose payment they confirmed themselves (their cash shift).
-- Non-members are not affected: the existing policies (platform staff, owners) still decide.

-- The stores where the signed-in member has a given order scope. Computed once per statement
-- (the policy wraps each call in a sub-select), not once per order row.
create or replace function public.my_order_scope_stores(p_scope text)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.store_id), '{}'::uuid[])
  from public.store_members m
  cross join lateral (
    select public.store_role_permissions(case when m.role = 'owner' then 'owner' else m.staff_role end) as perms
  ) p
  where m.user_id = (select auth.uid())
    and not public.is_dedicated_platform_account((select auth.uid()))
    and case p_scope
      when 'member' then true
      when 'full' then p.perms && array['orders.process', 'payments.collect']
      when 'kitchen' then 'orders.kitchen' = any (p.perms)
      when 'deliver' then 'orders.deliver' = any (p.perms)
      else false
    end;
$$;

revoke all on function public.my_order_scope_stores(text) from public, anon;
grant execute on function public.my_order_scope_stores(text) to authenticated;

drop policy if exists orders_staff_scope on public.orders;
create policy orders_staff_scope on public.orders
  as restrictive
  for select
  to authenticated
  using (
    not (store_id = any ((select public.my_order_scope_stores('member'))::uuid[]))
    or store_id = any ((select public.my_order_scope_stores('full'))::uuid[])
    or payment_confirmed_by = (select auth.uid())
    or (
      (status in ('pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery') or created_at >= now() - interval '1 day')
      and (
        store_id = any ((select public.my_order_scope_stores('kitchen'))::uuid[])
        or (fulfillment = 'delivery' and store_id = any ((select public.my_order_scope_stores('deliver'))::uuid[]))
      )
    )
  );
