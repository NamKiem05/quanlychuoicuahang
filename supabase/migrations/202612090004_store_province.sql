-- Province / city and ward of a store (decided 2026-12-08): chosen when the store is created, editable
-- in "Cấu hình cửa hàng". Since 1 July 2025 there are two levels only (34 provinces, then wards and
-- communes; no districts), the same data as src/lib/vietnam-checkout-addresses.json. Stores created
-- before this stay null until the owner picks them. The app requires both at creation and checks that
-- the ward belongs to the province (server action); the columns check what they can on their own.
begin;

alter table public.stores
  add column province_code smallint
    constraint stores_province_code_valid check (province_code is null or province_code in (
      1, 4, 8, 11, 12, 14, 15, 19, 20, 22, 24, 25, 31, 33, 37, 38, 40, 42, 44, 46,
      48, 51, 52, 56, 66, 68, 75, 79, 80, 82, 86, 91, 92, 96)),
  add column ward_code integer
    constraint stores_ward_code_valid check (ward_code is null or ward_code between 1 and 99999),
  add constraint stores_ward_needs_province check (ward_code is null or province_code is not null);

-- Public like the address (storefront); owners edit them through the existing stores_update_owner policy.
grant select (province_code, ward_code) on public.stores to anon, authenticated;
grant update (province_code, ward_code) on public.stores to authenticated;

-- Same function with two more arguments. They default to null so the code still deployed when this
-- runs (six named arguments) keeps creating stores until the new code is live.
drop function public.create_store_with_merchant_plan(text, text, text, text, text, uuid);
create function public.create_store_with_merchant_plan(
  store_name text, store_slug text, store_phone text, store_address text, store_location text, category_id uuid,
  store_province smallint default null, store_ward integer default null
) returns void language plpgsql security definer set search_path = '' as $$
declare buyer uuid := auth.uid(); new_store uuid;
begin
  if buyer is null then raise exception 'sign_in_required'; end if;
  if category_id is null or not exists (select 1 from public.business_categories where id = category_id) then raise exception 'invalid_business_category'; end if;
  if store_slug is null or char_length(store_slug) > 80 then raise exception 'invalid_store_slug'; end if;
  if store_slug in ('admin', 'api', 'auth', 'chat', 'dashboard', 'demo', 'login', 'merchant-plan', 'store-host', 'track-order', 'www') then raise exception 'reserved_store_slug'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(buyer::text, 142));
  if exists (select 1 from public.store_members where user_id = buyer) then raise exception 'existing_store'; end if;
  insert into public.stores (created_by, billing_owner_id, name, slug, phone, address, location, status, accepts_orders, business_category_id, province_code, ward_code)
    values (buyer, buyer, store_name, store_slug, store_phone, store_address, store_location::extensions.geography, 'active', false, category_id, store_province, store_ward)
    returning id into new_store;
  insert into public.store_members (store_id, user_id, role) values (new_store, buyer, 'owner');
end; $$;
revoke all on function public.create_store_with_merchant_plan(text, text, text, text, text, uuid, smallint, integer) from public, anon, authenticated;
grant execute on function public.create_store_with_merchant_plan(text, text, text, text, text, uuid, smallint, integer) to authenticated;

commit;
