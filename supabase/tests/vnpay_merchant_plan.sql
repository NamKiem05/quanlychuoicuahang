-- Run only on GrowDesk Test after 202612010009_vnpay_merchant_plan.sql; everything is rolled back.
-- Checks: VNPay settles a plan payment like SePay (amount check, idempotent, one transaction per
-- payment), SePay still works through the shared settlement, a manual bank record can approve a payment
-- again, and only the service role may call the confirmation functions or write the IPN log.
begin;
do $$
declare
  plan_code text := 'vnpay-test-' || left(replace(gen_random_uuid()::text, '-', ''), 10);
  buyers uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  codes text[] := '{}';
  buyer uuid;
  payment public.merchant_plan_payments%rowtype;
  refused boolean;
begin
  insert into public.service_plans (code, name, price_vnd, billing_months, trial_days, status)
    values (plan_code, 'VNPay test', 50000, 1, 0, 'active');
  foreach buyer in array buyers loop
    insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
      values (buyer, 'vnpay-' || buyer::text || '@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
    perform set_config('request.jwt.claim.sub', buyer::text, true);
    perform public.request_merchant_plan(plan_code);
    codes := codes || (select transfer_code from public.merchant_plan_payments where user_id = buyer and status = 'pending');
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);

  -- 1. VNPay: wrong amount refused, right amount activates, a repeated IPN is "already paid".
  if public.confirm_merchant_plan_vnpay(codes[1], 49999, '14422574', 'NCB', 'ATM') <> 'amount_mismatch' then raise exception '1: wrong amount accepted'; end if;
  if public.confirm_merchant_plan_vnpay(codes[1], 50000, '14422574', 'NCB', 'ATM') <> 'activated' then raise exception '1: payment not activated'; end if;
  select * into strict payment from public.merchant_plan_payments where transfer_code = codes[1];
  if payment.status <> 'approved' or payment.vnpay_transaction_no <> '14422574' or payment.vnpay_bank_code <> 'NCB'
     or payment.sepay_transaction_id is not null or payment.valid_until is null then
    raise exception '1: payment row %', payment;
  end if;
  if public.confirm_merchant_plan_vnpay(codes[1], 50000, '14422574', 'NCB', 'ATM') <> 'already_paid' then raise exception '1: repeated IPN not idempotent'; end if;

  -- 2. One VNPay transaction cannot pay two plan payments; malformed transaction numbers are refused.
  if public.confirm_merchant_plan_vnpay(codes[2], 50000, '14422574', 'NCB', 'ATM') <> 'duplicate_transaction' then raise exception '2: transaction reused'; end if;
  refused := false;
  begin perform public.confirm_merchant_plan_vnpay(codes[2], 50000, 'ABC-1', 'NCB', 'ATM');
  exception when others then refused := sqlerrm = 'invalid_transaction_id'; end;
  if not refused then raise exception '2: malformed transaction number accepted'; end if;
  if public.confirm_merchant_plan_vnpay('GGPFFFFFFFFFFFFFFFF', 50000, '1', 'NCB', 'ATM') <> 'unknown_code' then raise exception '2: unknown code'; end if;

  -- 3. SePay still settles through the shared function, unchanged results.
  if public.confirm_merchant_plan_transfer(codes[2], 50000, 'SEPAY-TEST-1') <> 'activated' then raise exception '3: SePay payment not activated'; end if;
  select * into strict payment from public.merchant_plan_payments where transfer_code = codes[2];
  if payment.sepay_transaction_id <> 'SEPAY-TEST-1' or payment.vnpay_transaction_no is not null then raise exception '3: SePay evidence %', payment; end if;
  if public.confirm_merchant_plan_transfer(codes[2], 50000, 'SEPAY-TEST-1') <> 'already_paid' then raise exception '3: SePay repeat'; end if;

  -- 4. Paid by VNPay after the merchant cancelled: kept for review, with the VNPay evidence.
  update public.merchant_plan_payments set status = 'cancelled', cancelled_at = now() where transfer_code = codes[3];
  if public.confirm_merchant_plan_vnpay(codes[3], 50000, '99887766', 'VNPAYQR', 'QRCODE') <> 'cancelled_payment_needs_review' then
    raise exception '4: cancelled payment not sent to review';
  end if;
  select * into strict payment from public.merchant_plan_payments where transfer_code = codes[3];
  if payment.status <> 'needs_review' or payment.vnpay_transaction_no <> '99887766' or payment.received_amount_vnd <> 50000 then
    raise exception '4: review row %', payment;
  end if;

  -- 5. Regression: an admin's manual bank record can approve a payment again (blocked since 202611300008).
  update public.merchant_plan_payments set status = 'approved', paid_at = now(), valid_from = now(),
    valid_until = now() + interval '1 month', bank_reference = 'FT' || left(replace(gen_random_uuid()::text, '-', ''), 12),
    received_amount_vnd = 50000
    where transfer_code = codes[4];
  -- ... and a payment never carries two kinds of evidence.
  refused := false;
  begin update public.merchant_plan_payments set vnpay_transaction_no = '55555' where transfer_code = codes[4];
  exception when check_violation then refused := true; end;
  if not refused then raise exception '5: payment with two kinds of evidence accepted'; end if;
end; $$;

-- 6. Only the service role may confirm or log; signed-in users may not.
set local role authenticated;
do $$
declare refused boolean;
begin
  refused := false;
  begin perform public.confirm_merchant_plan_vnpay('GGP0', 1, '1', 'NCB', 'ATM');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: authenticated user called confirm_merchant_plan_vnpay'; end if;
  refused := false;
  begin perform public.settle_merchant_plan_payment('GGP0', 1, 'vnpay', '1');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: authenticated user called settle_merchant_plan_payment'; end if;
  refused := false;
  begin insert into public.vnpay_ipn_events (signature_valid, result, rsp_code) values (true, 'forged', '00');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '6: authenticated user wrote the IPN log'; end if;
end; $$;
reset role;

set local role service_role;
insert into public.vnpay_ipn_events (txn_ref, signature_valid, result, rsp_code) values ('GGPTEST', false, 'invalid_signature', '97');
reset role;

-- The SQL Editor shows only the last result: this line means every check above passed.
select 'vnpay_merchant_plan: all checks passed' as result;
rollback;
