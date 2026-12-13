-- Delivery radius check without PostGIS (2026-12-13).
-- create_guest_order measured the delivery distance with PostGIS st_distance, so the first delivery
-- order on each new database connection paid for loading the PostGIS library (45-300 ms).
-- It now uses the haversine distance on stores.latitude / longitude (migration 202612130001).
-- The sphere (mean Earth radius 6 371 008.8 m) differs from PostGIS's WGS84 ellipsoid by at most
-- about 0.5 %: some 25 m at the edge of a 5 km radius. The rest of the function is unchanged.

create or replace function public.distance_m(
  from_latitude double precision, from_longitude double precision,
  to_latitude double precision, to_longitude double precision
)
returns double precision
language sql
immutable
parallel safe
set search_path to ''
as $function$
  select 2 * 6371008.8 * asin(least(1, sqrt(
    power(sin(radians(to_latitude - from_latitude) / 2), 2)
    + cos(radians(from_latitude)) * cos(radians(to_latitude)) * power(sin(radians(to_longitude - from_longitude) / 2), 2)
  )));
$function$;

CREATE OR REPLACE FUNCTION public.create_guest_order(requested_store_slug text, requested_customer_name text, requested_customer_phone text, requested_customer_note text, requested_items jsonb, requested_payment_method text, requested_fulfillment text, requested_delivery_address text, requested_delivery_latitude double precision, requested_delivery_longitude double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment_method public.payment_method;
  v_fulfillment public.fulfillment_method;
  v_result jsonb;
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_settings public.store_payment_methods%rowtype;
  v_payment_reference text;
  v_delivery_fee_vnd bigint := 0;
  v_delivery_distance_m integer;
  v_distance_m double precision;
  v_total_vnd bigint;
  v_delivery_address text;
  v_delivery_latitude double precision;
  v_delivery_longitude double precision;
begin
  if requested_payment_method not in ('cash_on_pickup', 'cash_on_delivery', 'bank_transfer') then
    raise exception 'invalid payment method' using errcode = '22023';
  end if;
  if requested_fulfillment not in ('pickup', 'delivery') then
    raise exception 'invalid fulfillment method' using errcode = '22023';
  end if;

  if requested_payment_method = 'cash_on_delivery' and requested_fulfillment <> 'delivery' then
    raise exception 'cash on delivery requires delivery fulfillment' using errcode = '22023';
  end if;
  if requested_payment_method = 'cash_on_pickup' and requested_fulfillment = 'delivery' then
    v_payment_method := 'cash_on_delivery'::public.payment_method;
  else
    v_payment_method := requested_payment_method::public.payment_method;
  end if;
  v_fulfillment := requested_fulfillment::public.fulfillment_method;

  -- Keep the original RPC responsible for validating products and customer details.
  v_result := public.create_guest_order(
    requested_store_slug,
    requested_customer_name,
    requested_customer_phone,
    requested_customer_note,
    requested_items
  );

  select * into v_order
  from public.orders
  where public_code = (v_result ->> 'public_code')
  for update;
  if not found then
    raise exception 'created order was not found' using errcode = 'P0002';
  end if;

  if v_fulfillment = 'delivery' then
    v_delivery_address := trim(coalesce(requested_delivery_address, ''));
    if length(v_delivery_address) not between 5 and 500
      or requested_delivery_latitude is null
      or requested_delivery_longitude is null
      or requested_delivery_latitude not between -90 and 90
      or requested_delivery_longitude not between -180 and 180 then
      raise exception 'invalid delivery details' using errcode = '22023';
    end if;

    select * into v_store
    from public.stores
    where id = v_order.store_id
    for share;
    if not found or not v_store.delivery_enabled or v_store.latitude is null or v_store.longitude is null then
      raise exception 'store delivery is unavailable' using errcode = '22023';
    end if;

    v_distance_m := public.distance_m(v_store.latitude, v_store.longitude, requested_delivery_latitude, requested_delivery_longitude);
    if v_distance_m > v_store.delivery_radius_m then
      raise exception 'delivery location is outside the store delivery radius' using errcode = '22023';
    end if;

    v_delivery_fee_vnd := v_store.delivery_fee_vnd;
    v_delivery_distance_m := round(v_distance_m)::integer;
    v_delivery_latitude := requested_delivery_latitude;
    v_delivery_longitude := requested_delivery_longitude;
  end if;

  v_total_vnd := v_order.subtotal_vnd + v_delivery_fee_vnd;
  if v_payment_method = 'bank_transfer' then
    if v_total_vnd <= 0 then
      raise exception 'bank transfer order must have a positive amount' using errcode = '22023';
    end if;

    select * into v_settings
    from public.store_payment_methods
    where store_id = v_order.store_id and is_enabled = true
    for share;
    if not found then
      raise exception 'bank transfer is not enabled for this store' using errcode = '22023';
    end if;

    v_payment_reference := 'GD' || upper(encode(extensions.gen_random_bytes(8), 'hex'));
  end if;

  update public.orders
  set fulfillment = v_fulfillment,
      delivery_address = v_delivery_address,
      delivery_latitude = v_delivery_latitude,
      delivery_longitude = v_delivery_longitude,
      delivery_distance_m = v_delivery_distance_m,
      delivery_fee_vnd = v_delivery_fee_vnd,
      total_vnd = v_total_vnd,
      payment_method = v_payment_method,
      payment_status = case when v_payment_method = 'bank_transfer' then 'awaiting_payment' else 'unpaid' end,
      payment_reference = v_payment_reference,
      payment_bank_code = v_settings.bank_code,
      payment_bank_name = v_settings.bank_name,
      payment_account_number = v_settings.account_number,
      payment_account_name = v_settings.account_name
  where id = v_order.id;

  return v_result || jsonb_build_object(
    'fulfillment', v_fulfillment,
    'delivery_address', v_delivery_address,
    'delivery_distance_m', v_delivery_distance_m,
    'delivery_fee_vnd', v_delivery_fee_vnd,
    'total_vnd', v_total_vnd,
    'payment_method', v_payment_method,
    'payment_status', case when v_payment_method = 'bank_transfer' then 'awaiting_payment' else 'unpaid' end,
    'payment_reference', v_payment_reference,
    'payment_bank_code', v_settings.bank_code,
    'payment_bank_name', v_settings.bank_name,
    'payment_account_number', v_settings.account_number,
    'payment_account_name', v_settings.account_name
  );
end;
$function$;
