-- Storefront default colour is now blue (#156fec) instead of green.
-- New stores get 'blue'; stores still on the old default 'green' move to 'blue' as agreed with the owner.
-- Stores that picked any other colour keep it. Published Theme Studio manifests are not touched.
begin;
alter table public.stores alter column theme_preset set default 'blue';
update public.stores set theme_preset = 'blue' where theme_preset = 'green';
commit;
