-- Contact phone validation (2026-12-10).
-- Sign-up and online checkout used to accept any 8-16 digits, so "23534533544353" passed and the
-- store or the platform could not call back. A contact phone must now be:
--   * a Vietnamese mobile number: 10 digits starting 03/05/07/08/09, also written +84... or 84...;
--     it is stored as 0xxxxxxxxx;
--   * or a foreign number: + then a country code (not 84) and 8 to 15 digits in all.
-- Spaces, dots, dashes and brackets are ignored. Same rules as src/lib/phone.ts (normalizePhone).
-- Existing rows are not changed; lookups compare digits only, so they keep working.

create or replace function public.normalize_contact_phone(input text)
returns text
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_compact text := regexp_replace(trim(coalesce(input, '')), '[[:space:]().-]', '', 'g');
  v_match text[];
begin
  v_match := regexp_match(v_compact, '^(?:\+84|84)([35789][0-9]{8})$');
  if v_match is not null then
    return '0' || v_match[1];
  end if;
  if v_compact ~ '^0[35789][0-9]{8}$' then
    return v_compact;
  end if;
  if v_compact ~ '^\+[1-9][0-9]{7,14}$' and v_compact !~ '^\+84' then
    return v_compact;
  end if;
  return null;
end;
$function$;

grant execute on function public.normalize_contact_phone(text) to anon, authenticated;

-- Sign-up keeps a valid phone (normalised) and drops anything else. It must never fail: social
-- logins create users with no phone at all.
create or replace function public.create_profile_for_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  signup_phone text := new.raw_user_meta_data ->> 'phone';
begin
  insert into public.profiles (id, display_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)),
    public.normalize_contact_phone(signup_phone)
  )
  on conflict (id) do nothing;
  return new;
end;
$function$;

-- Online checkout: same body as 202612100002, plus the phone is checked and normalised first.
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
  v_phone text := public.normalize_contact_phone(requested_customer_phone);
  v_phone_key text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_ip text := nullif(trim(v_headers ->> 'cf-connecting-ip'), '');
  v_ip_hash text;
  v_store_id uuid;
  v_result jsonb;
begin
  if v_phone is null then
    raise exception 'invalid customer phone' using errcode = '22023';
  end if;
  v_phone_key := public.store_customer_key(v_phone);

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
    v_phone,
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
