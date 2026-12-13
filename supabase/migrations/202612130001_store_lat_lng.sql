-- Store coordinates as plain numbers (2026-12-13).
-- Reading stores.location (PostGIS geography) makes each new database connection load the PostGIS
-- library first: about 45 ms, up to 250 ms cold. On prod the storefront query that loads a store page
-- (it selected location for the delivery map) averaged 109-234 ms, and get_store_location_coordinates
-- (Cấu hình cửa hàng) 323 ms, while the read itself takes under 1 ms.
-- latitude / longitude now mirror location, filled by a trigger on write (rare: store creation and the
-- location form). Readers use the numbers; location stays the source of truth for the delivery radius
-- check in create_guest_order.

alter table public.stores
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

create or replace function public.sync_store_lat_lng()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.location is null then
    new.latitude := null;
    new.longitude := null;
  else
    new.latitude := extensions.st_y(new.location::extensions.geometry);
    new.longitude := extensions.st_x(new.location::extensions.geometry);
  end if;
  return new;
end;
$function$;

drop trigger if exists sync_store_lat_lng on public.stores;
create trigger sync_store_lat_lng
  before insert or update of location, latitude, longitude on public.stores
  for each row execute function public.sync_store_lat_lng();

-- Backfill (fires the trigger for every row with a location) without touching updated_at.
alter table public.stores disable trigger stores_set_updated_at;
update public.stores set location = location where location is not null;
alter table public.stores enable trigger stores_set_updated_at;

-- Same read access as location (column grants); written only by the trigger.
grant select (latitude, longitude) on public.stores to anon, authenticated;

create or replace function public.get_store_location_coordinates(requested_store_id uuid)
returns table (latitude double precision, longitude double precision)
language sql
stable
set search_path to ''
as $function$
  select s.latitude, s.longitude
  from public.stores as s
  where s.id = requested_store_id
    and s.latitude is not null and s.longitude is not null
    and public.has_store_role(s.id, array['owner']::public.store_member_role[])
  limit 1;
$function$;
