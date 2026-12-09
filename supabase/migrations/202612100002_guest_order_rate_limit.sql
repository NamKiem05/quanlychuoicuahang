-- Guest order rate limit (2026-12-10).
-- Online guest orders (storefront checkout, create_guest_order_with_promotion -> create_guest_order)
-- now have two limits, checked in the database so no client can skip them:
--   1. one phone number: at most 3 orders waiting for the store (status pending) at a store at a time;
--      once the store confirms or rejects one, the guest may order again;
--   2. one network (IP): at most 10 orders to a store in 10 minutes. The limit is wide because guests
--      on 4G (carrier NAT) or on the store's wifi share one IP.
-- The IP is Cloudflare's cf-connecting-ip request header, which a client cannot set (Cloudflare
-- refuses such requests); x-forwarded-for is not used, as a client can prepend values to it.
-- Only a SHA-256 hash of the IP is kept, and rows older than a day are deleted.
-- Table orders (dine-in, create_dine_in_order) keep their own limit of 10 pending rounds per table.

create table if not exists public.guest_order_ip_hits (
  store_id uuid not null references public.stores(id) on delete cascade,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists guest_order_ip_hits_lookup_idx
  on public.guest_order_ip_hits (store_id, ip_hash, created_at);

-- Written only by create_guest_order (security definer); nobody reads it through the API.
alter table public.guest_order_ip_hits enable row level security;
revoke all on public.guest_order_ip_hits from public, anon, authenticated;

-- Same signature, security and search_path as 202612100001, so the grants are kept.
create or replace function public.create_guest_order(
  requested_store_slug text,
  requested_customer_name text,
  requested_customer_phone text,
  requested_customer_note text,
  requested_items jsonb,
  requested_payment_method text,
  requested_fulfillment text,
  requested_delivery_address text,
  requested_delivery_latitude double precision,
  requested_delivery_longitude double precision,
  requested_customer_email text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text := nullif(lower(trim(coalesce(requested_customer_email, ''))), '');
  v_phone_key text := public.store_customer_key(requested_customer_phone);
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_ip text := nullif(trim(v_headers ->> 'cf-connecting-ip'), '');
  v_ip_hash text;
  v_store_id uuid;
  v_result jsonb;
begin
  if v_email is not null and (
    length(v_email) not between 3 and 254
    or v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
  ) then
    raise exception 'invalid customer email' using errcode = '22023';
  end if;

  select id into v_store_id from public.stores where slug = requested_store_slug;

  if v_store_id is not null then
    -- Serialise orders of the same phone (and network) at the store, so parallel requests cannot
    -- all pass the counts below before any of them is saved.
    if v_phone_key <> '' then
      perform pg_advisory_xact_lock(hashtextextended('guest-order-phone:' || v_store_id || ':' || v_phone_key, 0));
      if (
        select count(*) from public.orders
        where store_id = v_store_id
          and public.store_customer_key(customer_phone) = v_phone_key
          and customer_phone is not null
          and table_id is null
          and status = 'pending'
      ) >= 3 then
        raise exception 'too many pending orders for this phone' using errcode = '22023';
      end if;
    end if;

    if v_ip is not null then
      v_ip_hash := encode(sha256(convert_to(v_ip, 'UTF8')), 'hex');
      perform pg_advisory_xact_lock(hashtextextended('guest-order-ip:' || v_store_id || ':' || v_ip_hash, 0));
      if (
        select count(*) from public.guest_order_ip_hits
        where store_id = v_store_id and ip_hash = v_ip_hash and created_at > now() - interval '10 minutes'
      ) >= 10 then
        raise exception 'too many orders from this network' using errcode = '22023';
      end if;
    end if;
  end if;

  v_result := public.create_guest_order(
    requested_store_slug,
    requested_customer_name,
    requested_customer_phone,
    requested_customer_note,
    requested_items,
    requested_payment_method,
    requested_fulfillment,
    requested_delivery_address,
    requested_delivery_latitude,
    requested_delivery_longitude
  );

  if v_email is not null then
    update public.orders
    set customer_email = v_email
    where public_code = (v_result ->> 'public_code');
  end if;

  if v_ip_hash is not null then
    insert into public.guest_order_ip_hits (store_id, ip_hash) values (v_store_id, v_ip_hash);
    delete from public.guest_order_ip_hits where store_id = v_store_id and created_at < now() - interval '1 day';
  end if;

  return v_result;
end;
$function$;
