-- Run only on GrowDesk Test after 202612020007_plan_payment_reconciliation.sql; everything is rolled back.
-- Checks: the review queue lists money that reached GrowDesk without a plan (paid after cancelling,
-- late upgrade, unmatched SePay transfers, VNPay charged twice) once each; activation only when the
-- amount matches, with the normal period rules; refunds and "no action" close items once; plan time
-- granted by an admin is a 0₫ approved period appended to the paid time and gets no invoice; a
-- refunded review gives the trial back; the invoice bank record sets valid_from again; only an
-- admin with a live session may use any of it.
begin;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('61000000-0000-4000-8000-000000000001', 'rec-admin@example.invalid', now(), '{"account_kind":"platform_admin"}', '{}'),
  ('61000000-0000-4000-8000-000000000002', 'rec-b1@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('61000000-0000-4000-8000-000000000003', 'rec-b2@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('61000000-0000-4000-8000-000000000004', 'rec-b3@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('61000000-0000-4000-8000-000000000005', 'rec-b4@example.invalid', now(), '{"created_by_platform_admin":true}', '{}'),
  ('61000000-0000-4000-8000-000000000006', 'rec-b5@example.invalid', now(), '{"created_by_platform_admin":true}', '{}');
insert into public.platform_admins (user_id) values ('61000000-0000-4000-8000-000000000001');
insert into auth.sessions (id, user_id, created_at, refreshed_at) values
  ('62000000-0000-4000-8000-000000000001', '61000000-0000-4000-8000-000000000001', now(), now());
update public.platform_payment_settings set sepay_enabled = true where id = true;

-- Fixtures (as the SQL Editor's role): a 50 000₫ / 1 month plan and one situation per buyer.
do $$
declare
  b1 uuid := '61000000-0000-4000-8000-000000000002';
  b2 uuid := '61000000-0000-4000-8000-000000000003';
  b3 uuid := '61000000-0000-4000-8000-000000000004';
  b4 uuid := '61000000-0000-4000-8000-000000000005';
  b5 uuid := '61000000-0000-4000-8000-000000000006';
  code text;
  category uuid;
begin
  insert into public.service_plans (code, name, price_vnd, billing_months, trial_days, status)
    values ('rec-test', 'Reconciliation test', 50000, 1, 0, 'active'), ('rec-draft', 'Draft test', 70000, 1, 0, 'draft');

  -- b1: cancelled, then paid the right amount by SePay -> needs_review.
  perform set_config('request.jwt.claim.sub', b1::text, true);
  perform public.request_merchant_plan('rec-test');
  select transfer_code into code from public.merchant_plan_payments where user_id = b1 and status = 'pending';
  update public.merchant_plan_payments set status = 'cancelled', cancelled_at = now() where transfer_code = code;
  if public.confirm_merchant_plan_transfer(code, 50000, 'SEPAY-REC-1') <> 'cancelled_payment_needs_review' then raise exception 'setup b1'; end if;
  -- A webhook retry of that same transfer is not new money.
  insert into public.sepay_plan_transfer_events (transaction_id, payment_code, amount_vnd, result)
    values ('SEPAY-REC-1', code, 50000, 'cancelled_payment_needs_review');
  -- VNPay charged b1's code again later (IPN logged twice: VNPay retries).
  insert into public.vnpay_ipn_events (txn_ref, transaction_no, response_code, transaction_status, amount_vnd, signature_valid, result, rsp_code)
    values (code || 'T1', '77001', '00', '00', 50000, true, 'paid_twice_needs_refund', '02'),
           (code || 'T1', '77001', '00', '00', 50000, true, 'paid_twice_needs_refund', '02'),
           (code || 'T2', '77002', '24', '02', 50000, true, 'failed_24', '00');

  -- b2: cancelled, then paid 45 000₫ -> needs_review with a different amount; then a second transfer.
  perform set_config('request.jwt.claim.sub', b2::text, true);
  perform public.request_merchant_plan('rec-test');
  select transfer_code into code from public.merchant_plan_payments where user_id = b2 and status = 'pending';
  update public.merchant_plan_payments set status = 'cancelled', cancelled_at = now() where transfer_code = code;
  if public.confirm_merchant_plan_transfer(code, 45000, 'SEPAY-REC-2') <> 'cancelled_payment_needs_review' then raise exception 'setup b2'; end if;
  insert into public.sepay_plan_transfer_events (transaction_id, payment_code, amount_vnd, result)
    values ('SEPAY-REC-2', code, 45000, 'cancelled_payment_needs_review'),
           ('SEPAY-REC-DUP', code, 5000, 'already_paid');

  -- b3: owns a store and paid one month (active), for grants.
  perform set_config('request.jwt.claim.sub', b3::text, true);
  perform public.request_merchant_plan('rec-test');
  select transfer_code into code from public.merchant_plan_payments where user_id = b3 and status = 'pending';
  if public.confirm_merchant_plan_transfer(code, 50000, 'SEPAY-REC-3') <> 'activated' then raise exception 'setup b3'; end if;
  insert into public.business_categories (name, slug, merchandise_mode) values ('Rec test', 'rec-test-category', 'food') returning id into category;
  insert into public.stores (created_by, name, slug, status, accepts_orders, business_category_id, billing_owner_id)
    values (b3, 'Rec store', 'rec-test-store', 'active', true, category, b3),
           (b3, 'Rec legacy', 'rec-test-legacy', 'active', true, category, null);

  -- b4: an upgrade paid after its quote expired (approved, period already over).
  insert into public.merchant_plan_payments (user_id, plan, amount_vnd, period_months, upgrade_amount_vnd, upgrade_expires_at,
    status, paid_at, sepay_transaction_id, valid_from, valid_until, created_at)
  values (b4, 'rec-test', 50000, 1, 12000, now() - interval '1 day', 'approved', now(), 'SEPAY-REC-LATE',
    now() - interval '1 day', now() - interval '1 day', now() - interval '3 days');

  -- A transfer with the wrong amount for b5's pending code, never applied.
  perform set_config('request.jwt.claim.sub', b5::text, true);
  perform public.request_merchant_plan('rec-test');
  select transfer_code into code from public.merchant_plan_payments where user_id = b5 and status = 'pending';
  if public.confirm_merchant_plan_transfer(code, 49000, 'SEPAY-REC-MISMATCH') <> 'amount_mismatch' then raise exception 'setup b5'; end if;
  insert into public.sepay_plan_transfer_events (transaction_id, payment_code, amount_vnd, result)
    values ('SEPAY-REC-MISMATCH', code, 49000, 'amount_mismatch');
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

set local role authenticated;
do $$
declare
  b1 uuid := '61000000-0000-4000-8000-000000000002';
  b2 uuid := '61000000-0000-4000-8000-000000000003';
  b3 uuid := '61000000-0000-4000-8000-000000000004';
  b4 uuid := '61000000-0000-4000-8000-000000000005';
  b5 uuid := '61000000-0000-4000-8000-000000000006';
  p1 uuid; p2 uuid; p4 uuid; code1 text; p3_until timestamptz; grant_id uuid;
  result jsonb; refused boolean; rec record; invoice uuid; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  -- Row level security applies from here: read the fixtures as the platform admin.
  perform set_config('request.jwt.claims', '{"sub":"61000000-0000-4000-8000-000000000001","session_id":"62000000-0000-4000-8000-000000000001"}', true);
  select id, transfer_code into strict p1, code1 from public.merchant_plan_payments where user_id = b1;
  select id into strict p2 from public.merchant_plan_payments where user_id = b2;
  select id into strict p4 from public.merchant_plan_payments where user_id = b4;

  -- 0. Without an admin session nothing is available.
  perform set_config('request.jwt.claims', format('{"sub":"%s"}', b1), true);
  refused := false;
  begin perform * from public.admin_plan_review_queue(); exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '0: merchant read the review queue'; end if;
  refused := false;
  begin perform public.admin_grant_plan_time((select id from public.stores where slug = 'rec-test-store'), 'rec-test', 30, 'Tự tặng mình');
  exception when insufficient_privilege then refused := true; end;
  if not refused then raise exception '0: merchant granted plan time'; end if;

  perform set_config('request.jwt.claims', '{"sub":"61000000-0000-4000-8000-000000000001","session_id":"62000000-0000-4000-8000-000000000001"}', true);

  -- 1. The queue: each open item once, retries and non-money events left out.
  if (select count(*) from public.admin_plan_review_queue() q where q.user_id in (b1, b2, b3, b4, b5)) <> 6 then
    raise exception '1: queue %', (select jsonb_agg(to_jsonb(q)) from public.admin_plan_review_queue() q where q.user_id in (b1, b2, b3, b4, b5));
  end if;
  if not exists (select 1 from public.admin_plan_review_queue() q where q.kind = 'cancelled_paid' and q.payment_id = p1 and q.can_activate)
    or not exists (select 1 from public.admin_plan_review_queue() q where q.kind = 'cancelled_paid' and q.payment_id = p2 and not q.can_activate and q.received_vnd = 45000)
    or not exists (select 1 from public.admin_plan_review_queue() q where q.kind = 'late_upgrade' and q.payment_id = p4)
    or not exists (select 1 from public.admin_plan_review_queue() q where q.kind = 'sepay_unmatched' and q.ref = 'SEPAY-REC-DUP')
    or not exists (select 1 from public.admin_plan_review_queue() q where q.kind = 'sepay_unmatched' and q.ref = 'SEPAY-REC-MISMATCH' and q.received_vnd = 49000)
    or (select count(*) from public.admin_plan_review_queue() q where q.kind = 'vnpay_unmatched' and q.ref = '77001') <> 1
    or exists (select 1 from public.admin_plan_review_queue() q where q.ref in ('SEPAY-REC-1', 'SEPAY-REC-2', '77002')) then
    raise exception '1: wrong items';
  end if;

  -- 2. A payment whose amount differs from the price cannot be activated; nor can a short note pass.
  refused := false;
  begin perform public.admin_activate_plan_payment(p2, 'Khách đã chuyển'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '2: activated a payment with a different amount'; end if;
  refused := false;
  begin perform public.admin_activate_plan_payment(p1, 'ok'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '2: short note accepted'; end if;

  -- 3. Activation: approved, one month from now (b1 had no paid time), recorded once.
  result := public.admin_activate_plan_payment(p1, 'Khách chuyển nhầm vào mã đã hủy, đúng số tiền');
  select * into rec from public.merchant_plan_payments where id = p1;
  if rec.status <> 'approved' or rec.cancelled_at is not null or rec.valid_from < now() - interval '1 minute'
    or rec.valid_until <> rec.valid_from + interval '1 month' or rec.sepay_transaction_id <> 'SEPAY-REC-1' then
    raise exception '3: activated row %', to_jsonb(rec);
  end if;
  if not exists (select 1 from public.plan_payment_reviews where payment_id = p1 and action = 'activated' and resolved_by = '61000000-0000-4000-8000-000000000001') then
    raise exception '3: decision not recorded';
  end if;
  refused := false;
  begin perform public.admin_activate_plan_payment(p1, 'Lần hai'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '3: activated twice'; end if;
  if exists (select 1 from public.admin_plan_review_queue() q where q.payment_id = p1 and q.kind = 'cancelled_paid') then raise exception '3: still in queue'; end if;

  -- 4. Refund of b2: not more than received; recorded once; the trial is available again.
  refused := false;
  begin perform public.admin_resolve_plan_money('payment', p2::text, 'refunded', 45001, 'Đã hoàn qua ngân hàng'); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '4: refund above amount received'; end if;
  perform public.admin_resolve_plan_money('payment', p2::text, 'refunded', 45000, 'Đã hoàn 45.000₫ qua VCB');
  refused := false;
  begin perform public.admin_resolve_plan_money('payment', p2::text, 'dismissed', null, 'Bấm lại'); exception when unique_violation then refused := true; end;
  if not refused then raise exception '4: resolved twice'; end if;
  if (select status from public.merchant_plan_payments where id = p2) <> 'needs_review' then raise exception '4: refunded payment changed status'; end if;

  -- 5. Late upgrade: no action needed (compensated otherwise).
  perform public.admin_resolve_plan_money('payment', p4::text, 'dismissed', null, 'Đã tặng thêm thời gian thay cho nâng cấp');
  if exists (select 1 from public.admin_plan_review_queue() q where q.payment_id = p4) then raise exception '5: late upgrade still open'; end if;
  refused := false;
  begin perform public.admin_resolve_plan_money('payment', p1::text, 'dismissed', null, 'Đơn đã kích hoạt'); exception when sqlstate '22023' or unique_violation then refused := true; end;
  if not refused then raise exception '5: resolved a payment that is not awaiting review'; end if;

  -- 6. SePay transfers: the mismatch and the duplicate are closed; an applied transfer is not an item.
  perform public.admin_resolve_plan_money('sepay', 'SEPAY-REC-MISMATCH', 'refunded', 49000, 'Hoàn lại, khách chuyển lại đúng số tiền');
  perform public.admin_resolve_plan_money('sepay', 'SEPAY-REC-DUP', 'refunded', 5000, 'Hoàn khoản chuyển thừa');
  refused := false;
  begin perform public.admin_resolve_plan_money('sepay', 'SEPAY-REC-1', 'dismissed', null, 'Không phải khoản lệch'); exception when sqlstate 'P0002' then refused := true; end;
  if not refused then raise exception '6: applied transfer treated as an item'; end if;

  -- 7. VNPay charged twice: refunded once.
  perform public.admin_resolve_plan_money('vnpay', '77001', 'refunded', 50000, 'Hoàn qua cổng VNPay');
  refused := false;
  begin perform public.admin_resolve_plan_money('vnpay', '77001', 'refunded', 50000, 'Lần hai'); exception when unique_violation then refused := true; end;
  if not refused then raise exception '7: VNPay refund recorded twice'; end if;
  if exists (select 1 from public.admin_plan_review_queue() q where q.user_id in (b1, b2, b3, b4, b5)) then
    raise exception '7: items left %', (select jsonb_agg(to_jsonb(q)) from public.admin_plan_review_queue() q where q.user_id in (b1, b2, b3, b4, b5));
  end if;

  -- 8. Grant: appended after the paid month, 0₫, in force once the paid month ends; refused for
  --    legacy stores, drafts and out-of-range days.
  select max(valid_until) into p3_until from public.merchant_plan_payments where user_id = b3 and status = 'approved';
  result := public.admin_grant_plan_time((select id from public.stores where slug = 'rec-test-store'), 'rec-test', 10, 'Bù 10 ngày do sự cố hệ thống');
  grant_id := (result ->> 'payment_id')::uuid;
  select * into rec from public.merchant_plan_payments where id = grant_id;
  if rec.user_id <> b3 or rec.amount_vnd <> 0 or not rec.is_admin_grant or rec.status <> 'approved'
    or rec.valid_from <> p3_until or rec.valid_until <> p3_until + interval '10 days'
    or rec.granted_by <> '61000000-0000-4000-8000-000000000001' or rec.grant_reason <> 'Bù 10 ngày do sự cố hệ thống' then
    raise exception '8: grant row %', to_jsonb(rec);
  end if;
  refused := false;
  begin perform public.admin_grant_plan_time((select id from public.stores where slug = 'rec-test-legacy'), 'rec-test', 10, 'Cửa hàng cũ');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '8: grant for a store without billing owner'; end if;
  refused := false;
  begin perform public.admin_grant_plan_time((select id from public.stores where slug = 'rec-test-store'), 'rec-draft', 10, 'Gói nháp');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '8: grant of a draft plan'; end if;
  refused := false;
  begin perform public.admin_grant_plan_time((select id from public.stores where slug = 'rec-test-store'), 'rec-test', 366, 'Quá dài');
  exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '8: grant over 365 days'; end if;

  -- 9. Grants get no invoice.
  refused := false;
  begin perform public.admin_create_service_invoice(grant_id); exception when sqlstate '22023' then refused := true; end;
  if not refused then raise exception '9: invoice for a grant'; end if;
  if exists (select 1 from public.admin_service_invoice_candidates(null, null) c where c.id = grant_id) then raise exception '9: grant offered for invoicing'; end if;

  -- 10. Regression: recording a bank transfer on an invoice approves with a start date and the plan period.
  perform set_config('request.jwt.claims', format('{"sub":"%s"}', b5), true);
  perform public.cancel_merchant_plan_payment((select transfer_code from public.merchant_plan_payments where user_id = b5 and status = 'pending'));
  perform public.request_merchant_plan('rec-test');
  perform set_config('request.jwt.claims', '{"sub":"61000000-0000-4000-8000-000000000001","session_id":"62000000-0000-4000-8000-000000000001"}', true);
  invoice := public.admin_issue_service_invoice((select id from public.merchant_plan_payments where user_id = b5 and status = 'pending'), today, today, null, null);
  -- now() is the transaction time, the same as the payment's created_at here.
  perform public.admin_record_service_invoice_transfer(invoice, 50000, now(), 'FT-REC-TEST-0001', 'Sao kê VCB');
  select p.* into rec from public.merchant_plan_payments p join public.service_invoices i on i.payment_id = p.id where i.id = invoice;
  if rec.status <> 'approved' or rec.valid_from is null or rec.valid_until <> rec.valid_from + interval '1 month' then
    raise exception '10: invoice transfer row %', to_jsonb(rec);
  end if;

  -- 11. The merchant sees the outcome of their own review, without the note.
  perform set_config('request.jwt.claims', format('{"sub":"%s"}', b2), true);
  select * into rec from public.my_plan_payment_review((select transfer_code from public.merchant_plan_payments where id = p2));
  if rec.action <> 'refunded' or rec.refunded_amount_vnd <> 45000 then raise exception '11: merchant view %', to_jsonb(rec); end if;
  if exists (select 1 from public.my_plan_payment_review(code1)) then
    raise exception '11: merchant read another account''s review';
  end if;
  if exists (select 1 from public.plan_payment_reviews) then raise exception '11: merchant read review notes'; end if;
end $$;

-- 12. Plan in force and trial availability (functions not exposed to signed-in users).
reset role;
do $$
begin
  if public.merchant_current_plan('61000000-0000-4000-8000-000000000002') is distinct from 'rec-test' then
    raise exception '12: activated payment not in force';
  end if;
  if not public.merchant_trial_available('61000000-0000-4000-8000-000000000003') then
    raise exception '12: refunded account lost its trial';
  end if;
  -- The grant is not in force yet: b3's paid month comes first.
  if public.merchant_current_plan('61000000-0000-4000-8000-000000000004') is distinct from 'rec-test'
    or not exists (select 1 from public.merchant_plan_payments where user_id = '61000000-0000-4000-8000-000000000004' and is_admin_grant and valid_from > now()) then
    raise exception '12: grant period';
  end if;
end $$;

select 'plan_payment_reconciliation: all checks passed' as result;
rollback;
