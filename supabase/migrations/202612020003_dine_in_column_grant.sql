-- stores is readable column by column since 202611180035_store_private_owner_fields.sql; every new
-- column needs its own grant (as 202611300011_store_social_links.sql did). 202612020002 missed it, so
-- reading stores.dine_in_enabled failed with "permission denied". Writes still go only through
-- store_set_dine_in_enabled.
grant select (dine_in_enabled) on public.stores to anon, authenticated;
notify pgrst, 'reload schema';
