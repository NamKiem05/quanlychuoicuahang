-- VNPay, part 2: the IPN route and the VNPay status check read a plan payment through this function.
-- The service role has no table grant on merchant_plan_payments (the SePay webhook only calls
-- functions), so reading the table directly failed with 42501 and every IPN answered 99.
begin;

create function public.vnpay_plan_payment_lookup(payment_code text)
returns table (user_id uuid, status text, amount_vnd integer, upgrade_amount_vnd integer, vnpay_transaction_no text)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.status, p.amount_vnd, p.upgrade_amount_vnd, p.vnpay_transaction_no
  from public.merchant_plan_payments p
  where p.transfer_code = payment_code;
$$;

revoke all on function public.vnpay_plan_payment_lookup(text) from public, anon, authenticated, service_role;
grant execute on function public.vnpay_plan_payment_lookup(text) to service_role;

commit;

-- Rollback: drop function public.vnpay_plan_payment_lookup(text);
