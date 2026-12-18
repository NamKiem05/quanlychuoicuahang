-- Default duration before handoff, independent of orders.estimated_ready_at.
alter table public.stores
  add column preparation_minutes smallint
  check (preparation_minutes between 1 and 240);

-- Existing stores_read_public_or_member and stores_update_owner policies apply.
grant select (preparation_minutes) on public.stores to anon, authenticated;
grant update (preparation_minutes) on public.stores to authenticated;
