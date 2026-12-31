-- Limit on guessing guest orders (2026-12-29).
-- A guest reaches an order with its code and the phone used when ordering. Every function that takes that
-- pair answered any number of tries. Now one network (IPv4 address, or IPv6 /64) may enter at most 20
-- different wrong pairs in 15 minutes; after that these functions answer HTTP 429 (SQLSTATE PT429,
-- 'too many order lookups') until the window passes, also for a right pair (otherwise guessing could go on).
--
-- * Only wrong pairs count, and the same wrong pair counts once: pages that refresh an order every few
--   seconds, and many customers behind one mobile network address, are not affected.
-- * A signed-in customer always reaches their own order. The server's own calls (service_role) are not
--   counted: they all come from the hosting provider's addresses, and its routes have their own limits.
-- * A wrong pair is answered with a value, never an exception: an exception would roll back the record of it.
--   Functions that raised 'order not found' for a wrong pair now return {"error": "order not found"}.
-- * The IP is Cloudflare's cf-connecting-ip header, stored only as a hash; rows are deleted after a day.
--
-- The existing functions keep their bodies: each is renamed to *_unlimited, closed to every client role, and
-- called by a function with the old name and arguments. To change what one does, replace the *_unlimited one.
begin;

create table public.guest_order_lookup_misses (
  ip_hash text not null,
  pair_hash text not null,
  created_at timestamptz not null default now(),
  primary key (ip_hash, pair_hash)
);
create index guest_order_lookup_misses_created_idx on public.guest_order_lookup_misses (created_at);

-- Written and read only by guest_order_pair_matches (security definer).
alter table public.guest_order_lookup_misses enable row level security;
revoke all on public.guest_order_lookup_misses from public, anon, authenticated;

-- Hash of the caller's network, or null without the header (a call that did not come through the API).
create function public.guest_lookup_ip_hash()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ip text := nullif(btrim(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> 'cf-connecting-ip'), '');
begin
  if v_ip is null then
    return null;
  end if;
  begin
    -- One IPv6 customer owns a whole /64: count the network, not the address.
    if family(v_ip::inet) = 6 then
      v_ip := network(set_masklen(v_ip::inet, 64))::text;
    end if;
  exception when invalid_text_representation then
    null; -- Not an address: count the text as it is.
  end;
  return encode(sha256(convert_to(v_ip, 'UTF8')), 'hex');
end;
$$;
revoke all on function public.guest_lookup_ip_hash() from public, anon, authenticated;

-- True when an order has this code and phone. Records a wrong pair; raises PT429 when the network is over the limit.
create function public.guest_order_pair_matches(p_code text, p_phone text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_ip text;
  v_customer uuid;
  v_found boolean;
begin
  if v_code = '' or v_phone = '' then
    return false;
  end if;

  select o.customer_user_id into v_customer
  from public.orders o
  where o.public_code = v_code and regexp_replace(o.customer_phone, '[^0-9]', '', 'g') = v_phone;
  v_found := found;

  if auth.role() = 'service_role' or (v_found and v_customer = auth.uid()) then
    return v_found;
  end if;

  v_ip := public.guest_lookup_ip_hash();
  if v_ip is null then
    return v_found;
  end if;

  if (select count(*) from public.guest_order_lookup_misses m
      where m.ip_hash = v_ip and m.created_at > now() - interval '15 minutes') >= 20 then
    raise exception 'too many order lookups' using errcode = 'PT429';
  end if;

  if not v_found then
    delete from public.guest_order_lookup_misses where created_at < now() - interval '1 day';
    insert into public.guest_order_lookup_misses as m (ip_hash, pair_hash)
      values (v_ip, encode(sha256(convert_to(v_code || '|' || v_phone, 'UTF8')), 'hex'))
      on conflict (ip_hash, pair_hash) do update set created_at = now()
        where m.created_at <= now() - interval '15 minutes';
  end if;
  return v_found;
end;
$$;
revoke all on function public.guest_order_pair_matches(text, text) from public, anon, authenticated;

alter function public.track_guest_order(text, text) rename to track_guest_order_unlimited;
alter function public.guest_cancel_order(text, text, text, text, text, text) rename to guest_cancel_order_unlimited;
alter function public.request_guest_order_cancellation(text, text, text) rename to request_guest_order_cancellation_unlimited;
alter function public.guest_submit_refund_account(text, text, text, text, text) rename to guest_submit_refund_account_unlimited;
alter function public.guest_refund_account(text, text) rename to guest_refund_account_unlimited;
alter function public.guest_refund_receipts(text, text) rename to guest_refund_receipts_unlimited;
alter function public.create_guest_review(text, text, integer, text) rename to create_guest_review_unlimited;
alter function public.claim_order_confirmation_email(text, text) rename to claim_order_confirmation_email_unlimited;

revoke all on function
  public.track_guest_order_unlimited(text, text),
  public.guest_cancel_order_unlimited(text, text, text, text, text, text),
  public.request_guest_order_cancellation_unlimited(text, text, text),
  public.guest_submit_refund_account_unlimited(text, text, text, text, text),
  public.guest_refund_account_unlimited(text, text),
  public.guest_refund_receipts_unlimited(text, text),
  public.create_guest_review_unlimited(text, text, integer, text),
  public.claim_order_confirmation_email_unlimited(text, text)
from public, anon, authenticated;

-- Not called since 202612180001, and it gave the customer's email for a code and phone.
revoke all on function public.get_order_confirmation_details(text, text) from public, anon, authenticated;

create function public.track_guest_order(requested_public_code text, requested_customer_phone text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then return null; end if;
  return public.track_guest_order_unlimited(requested_public_code, requested_customer_phone);
end;
$$;

-- guest_cancel_order(text, text, text), for older pages, calls this one by name.
create function public.guest_cancel_order(
  requested_public_code text, requested_customer_phone text, requested_reason text,
  requested_holder_name text, requested_account_number text, requested_bank_code text
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then
    return jsonb_build_object('error', 'order not found');
  end if;
  return public.guest_cancel_order_unlimited(requested_public_code, requested_customer_phone, requested_reason,
    requested_holder_name, requested_account_number, requested_bank_code);
end;
$$;

create function public.request_guest_order_cancellation(requested_public_code text, requested_customer_phone text, requested_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then
    return jsonb_build_object('error', 'order not found');
  end if;
  return public.request_guest_order_cancellation_unlimited(requested_public_code, requested_customer_phone, requested_reason);
end;
$$;

create function public.guest_submit_refund_account(
  requested_public_code text, requested_customer_phone text,
  requested_holder_name text, requested_account_number text, requested_bank_code text
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then
    return jsonb_build_object('error', 'order not found');
  end if;
  return public.guest_submit_refund_account_unlimited(requested_public_code, requested_customer_phone,
    requested_holder_name, requested_account_number, requested_bank_code);
end;
$$;

create function public.guest_refund_account(requested_public_code text, requested_customer_phone text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then return null; end if;
  return public.guest_refund_account_unlimited(requested_public_code, requested_customer_phone);
end;
$$;

create function public.guest_refund_receipts(requested_public_code text, requested_customer_phone text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then return '[]'::jsonb; end if;
  return public.guest_refund_receipts_unlimited(requested_public_code, requested_customer_phone);
end;
$$;

create function public.create_guest_review(
  requested_public_code text, requested_customer_phone text, requested_rating integer, requested_body text
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then
    return jsonb_build_object('error', 'order not found');
  end if;
  return public.create_guest_review_unlimited(requested_public_code, requested_customer_phone, requested_rating, requested_body);
end;
$$;

create function public.claim_order_confirmation_email(requested_public_code text, requested_customer_phone text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.guest_order_pair_matches(requested_public_code, requested_customer_phone) then return null; end if;
  return public.claim_order_confirmation_email_unlimited(requested_public_code, requested_customer_phone);
end;
$$;

revoke all on function
  public.track_guest_order(text, text),
  public.guest_cancel_order(text, text, text, text, text, text),
  public.request_guest_order_cancellation(text, text, text),
  public.guest_submit_refund_account(text, text, text, text, text),
  public.guest_refund_account(text, text),
  public.guest_refund_receipts(text, text),
  public.create_guest_review(text, text, integer, text),
  public.claim_order_confirmation_email(text, text)
from public;
grant execute on function
  public.track_guest_order(text, text),
  public.guest_cancel_order(text, text, text, text, text, text),
  public.request_guest_order_cancellation(text, text, text),
  public.guest_submit_refund_account(text, text, text, text, text),
  public.guest_refund_account(text, text),
  public.guest_refund_receipts(text, text),
  public.create_guest_review(text, text, integer, text),
  public.claim_order_confirmation_email(text, text)
to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
