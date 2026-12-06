-- Order bell by staff role (decided 2026-12-06): the bell listens to status changes so the kitchen hears
-- "đơn cần làm" (confirmed), the counter / waiter / shipper hear "món đã xong" (ready).
-- store_order_events (202611180019) already records every status change with its actor; this only
-- publishes it to Supabase Realtime. Reading stays limited by its RLS policy (members of the store).
-- Rerunning: safe.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'store_order_events'
  ) then
    alter publication supabase_realtime add table public.store_order_events;
  end if;
end;
$$;
