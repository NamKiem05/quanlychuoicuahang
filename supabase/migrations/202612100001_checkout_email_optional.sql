-- Checkout email optional (2026-12-10).
-- Guests of food stores may leave the email empty: the order is still kept on their device (code +
-- phone) and found again with code + phone. An email that is given is still checked as before, and
-- orders.customer_email stays NULL when none is given (orders_customer_email_format_check allows NULL).
-- Without an email there is no confirmation email and the order does not appear in the email-code
-- order history (guest_order_history_request), which matches orders by phone + email.
-- Same signature, security and search_path as before, so the grants are kept.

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
  v_result jsonb;
begin
  if v_email is not null and (
    length(v_email) not between 3 and 254
    or v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'
  ) then
    raise exception 'invalid customer email' using errcode = '22023';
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

  return v_result;
end;
$function$;
