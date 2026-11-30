-- Zalo and Facebook links of a store, shown on its storefront next to the phone number.
--
-- The app normalises what the owner types (a phone number becomes https://zalo.me/<digits>);
-- the checks below keep only https links to the two services, so a storefront never renders a
-- link to another site or a javascript: URL even if a client writes the column directly.
begin;

alter table public.stores
  add column zalo_url text
    check (zalo_url is null or (char_length(zalo_url) <= 200 and zalo_url ~ '^https://zalo\.me/[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$')),
  add column facebook_url text
    check (facebook_url is null or (char_length(facebook_url) <= 300 and facebook_url ~ '^https://(www\.|m\.)?(facebook\.com|fb\.com)/[A-Za-z0-9._~/?=&%-]+$'));

-- Public like phone and address (202611180035 granted select per column, so new columns need it).
grant select (zalo_url, facebook_url) on public.stores to anon, authenticated;
-- Owners edit them through the existing stores_update_owner policy.
grant update (zalo_url, facebook_url) on public.stores to authenticated;

commit;
