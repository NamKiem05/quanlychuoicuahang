-- Promotion code attempt limit (2026-12-14).
-- Before this, anyone could guess a store's coupon codes without limit: preview_store_promotion
-- (checkout "Áp dụng" and the table bill) and create_guest_order_with_promotion answered every try.
-- Now one network (IP) may enter at most 10 wrong codes at a store in 10 minutes; after that both
-- functions refuse codes from that network until the window passes. Correct codes are not counted.
--
-- A wrong code is answered with {"error": "promotion_unavailable"} instead of an exception, because
-- an exception rolls back the transaction and would erase the record of the failed attempt.
-- When the limit is hit the answer is {"error": "too_many_promotion_attempts"}.
-- The IP is Cloudflare's cf-connecting-ip header, hashed with SHA-256 as in 202612100002; requests
-- without it (server to server) are not limited. Rows older than a day are deleted.

create table if not exists public.promotion_attempt_hits (
  store_id uuid not null references public.stores(id) on delete cascade,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists promotion_attempt_hits_lookup_idx
  on public.promotion_attempt_hits (store_id, ip_hash, created_at);

-- Written and read only by the functions below (security definer); nobody uses it through the API.
alter table public.promotion_attempt_hits enable row level security;
revoke all on public.promotion_attempt_hits from public, anon, authenticated;

-- SHA-256 of the caller's Cloudflare IP, or null when the header is missing.
create or replace function public.promotion_attempt_ip_hash()
returns text
language sql
stable
set search_path to ''
as $$
  select encode(sha256(convert_to(ip, 'UTF8')), 'hex')
  from (
    select nullif(trim(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> 'cf-connecting-ip'), '') as ip
  ) h
  where ip is not null;
$$;

create or replace function public.promotion_attempts_blocked(target_store_id uuid, target_ip_hash text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select target_store_id is not null and target_ip_hash is not null and (
    select count(*) from public.promotion_attempt_hits
    where store_id = target_store_id and ip_hash = target_ip_hash and created_at > now() - interval '10 minutes'
  ) >= 10;
$$;

create or replace function public.record_failed_promotion_attempt(target_store_id uuid, target_ip_hash text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if target_store_id is null or target_ip_hash is null then
    return;
  end if;
  insert into public.promotion_attempt_hits (store_id, ip_hash) values (target_store_id, target_ip_hash);
  delete from public.promotion_attempt_hits where store_id = target_store_id and created_at < now() - interval '1 day';
end;
$$;

revoke all on function public.promotion_attempt_ip_hash() from public, anon, authenticated;
revoke all on function public.promotion_attempts_blocked(uuid, text) from public, anon, authenticated;
revoke all on function public.record_failed_promotion_attempt(uuid, text) from public, anon, authenticated;

-- Same signature and security as before, so the grants are kept. No longer STABLE: it writes.
create or replace function public.preview_store_promotion(requested_store_slug text, requested_promotion_code text, requested_subtotal_vnd bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_promotion public.store_promotions%rowtype;
  v_today date := timezone('Asia/Ho_Chi_Minh', now())::date;
  v_discount bigint;
  v_store_id uuid;
  v_ip_hash text := public.promotion_attempt_ip_hash();
begin
  select s.id into v_store_id
  from public.stores as s
  where s.slug = lower(trim(coalesce(requested_store_slug, '')))
    and s.status = 'active'
    and s.accepts_orders = true;

  if v_store_id is null or requested_subtotal_vnd is null or requested_subtotal_vnd <= 0 then
    raise exception 'promotion is unavailable' using errcode = '22023';
  end if;

  if public.promotion_attempts_blocked(v_store_id, v_ip_hash) then
    return jsonb_build_object('error', 'too_many_promotion_attempts');
  end if;

  select p.* into v_promotion
  from public.store_promotions as p
  where p.store_id = v_store_id
    and p.code = upper(trim(coalesce(requested_promotion_code, '')))
    and p.is_active = true;

  if not found
    or v_promotion.starts_on > v_today
    or (v_promotion.ends_on is not null and v_promotion.ends_on < v_today)
    or (v_promotion.usage_limit is not null and v_promotion.usage_count >= v_promotion.usage_limit)
    or requested_subtotal_vnd < v_promotion.minimum_subtotal_vnd then
    perform public.record_failed_promotion_attempt(v_store_id, v_ip_hash);
    return jsonb_build_object('error', 'promotion_unavailable');
  end if;

  if v_promotion.discount_type = 'percent' then
    v_discount := greatest(
      1::bigint,
      floor(requested_subtotal_vnd::numeric * v_promotion.discount_value::numeric / 100)::bigint
    );
  else
    v_discount := least(requested_subtotal_vnd, v_promotion.discount_value);
  end if;
  v_discount := least(requested_subtotal_vnd, v_discount);

  return jsonb_build_object(
    'promotion_code', v_promotion.code,
    'discount_vnd', v_discount
  );
end;
$function$;

-- Same signature and security as before. The order and the coupon are handled inside a
-- sub-block: a wrong code undoes the order (as before) but the failed attempt is still saved.
create or replace function public.create_guest_order_with_promotion(requested_store_slug text, requested_customer_name text, requested_customer_phone text, requested_customer_note text, requested_items jsonb, requested_payment_method text, requested_fulfillment text, requested_delivery_address text, requested_delivery_latitude double precision, requested_delivery_longitude double precision, requested_customer_email text, requested_promotion_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
  v_order public.orders%rowtype;
  v_promotion public.store_promotions%rowtype;
  v_code text := upper(trim(coalesce(requested_promotion_code, '')));
  v_today date := timezone('Asia/Ho_Chi_Minh', now())::date;
  v_discount bigint;
  v_total bigint;
  v_store_id uuid;
  v_ip_hash text;
begin
  if v_code = '' then
    v_result := public.create_guest_order(
      requested_store_slug, requested_customer_name, requested_customer_phone, requested_customer_note,
      requested_items, requested_payment_method, requested_fulfillment, requested_delivery_address,
      requested_delivery_latitude, requested_delivery_longitude, requested_customer_email
    );
    return v_result || jsonb_build_object('promotion_code', null, 'discount_vnd', 0);
  end if;

  select id into v_store_id from public.stores where slug = requested_store_slug;
  v_ip_hash := public.promotion_attempt_ip_hash();
  if public.promotion_attempts_blocked(v_store_id, v_ip_hash) then
    return jsonb_build_object('error', 'too_many_promotion_attempts');
  end if;

  begin
    v_result := public.create_guest_order(
      requested_store_slug, requested_customer_name, requested_customer_phone, requested_customer_note,
      requested_items, requested_payment_method, requested_fulfillment, requested_delivery_address,
      requested_delivery_latitude, requested_delivery_longitude, requested_customer_email
    );

    if v_code !~ '^[A-Z0-9][A-Z0-9-]{2,23}$' then
      raise exception 'promotion is unavailable' using errcode = '22023';
    end if;

    select * into v_order
    from public.orders
    where public_code = (v_result ->> 'public_code')
    for update;
    if not found then
      raise exception 'created order was not found' using errcode = 'P0002';
    end if;

    select * into v_promotion
    from public.store_promotions
    where store_id = v_order.store_id
      and code = v_code
    for update;
    if not found
      or not v_promotion.is_active
      or v_promotion.starts_on > v_today
      or (v_promotion.ends_on is not null and v_promotion.ends_on < v_today)
      or (v_promotion.usage_limit is not null and v_promotion.usage_count >= v_promotion.usage_limit)
      or v_order.subtotal_vnd < v_promotion.minimum_subtotal_vnd
      or v_order.subtotal_vnd <= 0 then
      raise exception 'promotion is unavailable' using errcode = '22023';
    end if;

    if v_promotion.discount_type = 'percent' then
      v_discount := greatest(
        1::bigint,
        floor(v_order.subtotal_vnd::numeric * v_promotion.discount_value::numeric / 100)::bigint
      );
    else
      v_discount := least(v_order.subtotal_vnd, v_promotion.discount_value);
    end if;
    v_discount := least(v_order.subtotal_vnd, v_discount);
    v_total := v_order.subtotal_vnd + v_order.delivery_fee_vnd - v_discount;

    if v_order.payment_method = 'bank_transfer' and v_total <= 0 then
      raise exception 'promotion makes bank transfer total zero' using errcode = '22023';
    end if;

    update public.orders
    set promotion_code = v_code,
        discount_vnd = v_discount,
        total_vnd = v_total
    where id = v_order.id;

    update public.store_promotions
    set usage_count = usage_count + 1
    where id = v_promotion.id;
  exception when sqlstate '22023' then
    if sqlerrm <> 'promotion is unavailable' then
      raise;
    end if;
    -- The order is already undone (sub-block rollback); keep the record of the wrong code.
    perform public.record_failed_promotion_attempt(v_store_id, v_ip_hash);
    return jsonb_build_object('error', 'promotion_unavailable');
  end;

  return v_result || jsonb_build_object(
    'promotion_code', v_code,
    'discount_vnd', v_discount,
    'total_vnd', v_total
  );
end;
$function$;
