-- Light "Việc cần làm" figures for the store dashboard (/dashboard, 2026-12-27).
--
-- Since the page-wide period (202612270003) the dashboard used get_merchant_overview (202612100005)
-- only for the task tiles and the "first order" check of the ready checklist, but that function still
-- worked out all-time revenue, customers, top dishes and daily orders: about 130 ms on Test for a
-- store with a few dozen orders, growing with every order. This one answers only what is used now:
-- orders waiting to be confirmed, orders in progress, dishes low on stock, and whether the store has
-- any order at all. Each is a count on the (store_id, status, created_at) index or a single lookup.
--
-- Same access as get_merchant_overview: a member of the store (has_store_role) with a live session
-- (growdesk_session_is_active); anyone else gets null. get_merchant_overview stays for pages already
-- open on the previous version.

begin;

create function public.get_merchant_tasks(p_store_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
with permitted as (
  select p_store_id as id where public.has_store_role(p_store_id) and public.growdesk_session_is_active()
)
select case when not exists (select 1 from permitted) then null else jsonb_build_object(
  'new_orders', (select count(*) from public.orders o join permitted p on p.id = o.store_id where o.status = 'pending'),
  'processing_orders', (select count(*) from public.orders o join permitted p on p.id = o.store_id
    where o.status in ('confirmed', 'preparing', 'ready', 'out_for_delivery')),
  'low_stock', (select count(*) from public.products x join permitted p on p.id = x.store_id
    where x.status = 'active' and x.stock_quantity <= x.low_stock_threshold),
  'has_orders', exists (select 1 from public.orders o join permitted p on p.id = o.store_id)
) end;
$$;

revoke all on function public.get_merchant_tasks(uuid) from public, anon;
grant execute on function public.get_merchant_tasks(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Rollback (by hand):
--   drop function public.get_merchant_tasks(uuid);
