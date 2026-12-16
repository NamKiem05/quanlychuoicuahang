-- Richer customer addresses for the mobile app: what kind of place it is, its parts, the map point,
-- a note for the courier, and one default address per customer.
--
-- Extends public.customer_addresses (202611190003) instead of adding a second table. The "address"
-- column stays the full one-line address, so the web's address book and retail checkout keep
-- working unchanged; every new column is optional or has a default.

alter table public.customer_addresses
  add column address_type text not null default 'other'
    check (address_type in ('home', 'work', 'other')),
  add column province text check (province is null or length(trim(province)) between 1 and 120),
  add column ward text check (ward is null or length(trim(ward)) between 1 and 120),
  add column street_address text
    check (street_address is null or length(trim(street_address)) between 1 and 300),
  add column latitude double precision check (latitude is null or latitude between -90 and 90),
  add column longitude double precision check (longitude is null or longitude between -180 and 180),
  add column delivery_note text check (delivery_note is null or length(delivery_note) <= 300),
  add column is_default boolean not null default false,
  -- A point is both coordinates or neither.
  add constraint customer_addresses_point_pair
    check ((latitude is null) = (longitude is null));

-- At most one default per customer.
create unique index customer_addresses_one_default_idx
  on public.customer_addresses (user_id) where is_default;

-- The customer's first address becomes the default, and making one the default clears the others,
-- in the same statement. Runs as the caller: RLS already limits it to the caller's own rows.
create function public.customer_addresses_keep_one_default()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' and not new.is_default and not exists (
    select 1 from public.customer_addresses a where a.user_id = new.user_id
  ) then
    new.is_default := true;
  end if;
  if new.is_default then
    update public.customer_addresses
      set is_default = false
      where user_id = new.user_id and id <> new.id and is_default;
  end if;
  return new;
end;
$$;

create trigger customer_addresses_keep_one_default
  before insert or update of is_default on public.customer_addresses
  for each row execute function public.customer_addresses_keep_one_default();

-- When the default is deleted, the most recently updated remaining address takes over.
create function public.customer_addresses_promote_default()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.is_default then
    update public.customer_addresses
      set is_default = true
      where id = (
        select a.id from public.customer_addresses a
        where a.user_id = old.user_id
        order by a.updated_at desc
        limit 1
      );
  end if;
  return null;
end;
$$;

create trigger customer_addresses_promote_default
  after delete on public.customer_addresses
  for each row execute function public.customer_addresses_promote_default();

revoke all on function public.customer_addresses_keep_one_default() from public, anon, authenticated;
revoke all on function public.customer_addresses_promote_default() from public, anon, authenticated;

-- Customers may write the new columns too; user_id stays out of the grants (it defaults to
-- auth.uid() and the policies check it), so nobody can move an address to another account.
grant insert (
  address_type, province, ward, street_address, latitude, longitude, delivery_note, is_default
) on public.customer_addresses to authenticated;
grant update (
  address_type, province, ward, street_address, latitude, longitude, delivery_note, is_default
) on public.customer_addresses to authenticated;
