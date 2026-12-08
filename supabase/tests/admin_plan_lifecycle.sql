-- Run only on GrowDesk Test after 202612090002_admin_plan_lifecycle.sql; everything is rolled back.
-- Fake accounts pay in 2031 so real payments do not mix in; "now" is pinned to 2031-06-20 12:00 (VN).
-- Accounts:
--   A  paid Jan 15 → May 15 (renewed on time), then stops          → churn in May
--   B  paid Apr 1 → May 1, renewed 4 days late, then again          → one subscription, never churn
--   C  paid Mar 10 → Apr 10, back May 1 → Jun 1 (21-day gap)        → churn in April, back in May, churn in June
--   D  new May 20 → Jun 20 10:00                                    → ended 2 h before "now": pending in June
--   E  new Jun 1, upgrade Jun 10 → Jul 1                             → one new account in June
--   F  trial May 3 → 17, paid May 16 → Jun 16                        → trial converted; pending in June
--   G  trial May 5 → 19, never pays                                  → not converted
--   H  trial May 25 → Jun 8, never pays                              → not converted (grace over Jun 15)
--   H2 trial Jun 15 → 29                                             → still in trial (June cohort)
--   I  admin grant May 10                                            → a grant, not a paying account
begin;
do $$
declare
  ids uuid[] := array(select gen_random_uuid() from generate_series(1, 11));
  a uuid := ids[1]; b uuid := ids[2]; c uuid := ids[3]; d uuid := ids[4]; e uuid := ids[5]; f uuid := ids[6];
  g uuid := ids[7]; h uuid := ids[8]; h2 uuid := ids[9]; i uuid := ids[10]; admin uuid := ids[11];
  now_at timestamptz := '2031-06-20 12:00+07';
  r jsonb; m jsonb; n int := 0;
  -- One paid period: starts and ends at 10:00 Vietnam time.
  pay_from text; pay_to text;
begin
  insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  select u, 'lifecycle-' || u::text || '@example.invalid', now(), '{}', '{}' from unnest(ids) as u;

  -- Paid periods: (user, from, until, upgrade?)
  insert into public.merchant_plan_payments(user_id, plan, amount_vnd, status, paid_at, valid_from, valid_until, sepay_transaction_id, period_months, upgrade_amount_vnd, upgrade_expires_at)
  select x.u, 'basic', 49000, 'approved', x.f, x.f, x.t, 'LIFECYCLE-' || gen_random_uuid()::text, 1, x.up, case when x.up is null then null else x.t end
  from (values
    (a, '2031-01-15 10:00+07'::timestamptz, '2031-03-15 10:00+07'::timestamptz, null::int),
    (a, '2031-03-15 10:00+07', '2031-04-15 10:00+07', null),
    (a, '2031-04-15 10:00+07', '2031-05-15 10:00+07', null),
    (b, '2031-04-01 10:00+07', '2031-05-01 10:00+07', null),
    (b, '2031-05-05 10:00+07', '2031-06-05 10:00+07', null),
    (b, '2031-06-05 10:00+07', '2031-07-05 10:00+07', null),
    (c, '2031-03-10 10:00+07', '2031-04-10 10:00+07', null),
    (c, '2031-05-01 10:00+07', '2031-06-01 10:00+07', null),
    (d, '2031-05-20 10:00+07', '2031-06-20 10:00+07', null),
    (e, '2031-06-01 10:00+07', '2031-07-01 10:00+07', null),
    (e, '2031-06-10 10:00+07', '2031-07-01 10:00+07', 30000),
    (f, '2031-05-16 10:00+07', '2031-06-16 10:00+07', null)
  ) as x(u, f, t, up);

  -- Trials and the grant (0₫, no bank evidence).
  insert into public.merchant_plan_payments(user_id, plan, amount_vnd, status, paid_at, valid_from, valid_until, is_trial)
  values (f, 'basic', 0, 'approved', '2031-05-03 10:00+07', '2031-05-03 10:00+07', '2031-05-17 10:00+07', true),
         (g, 'basic', 0, 'approved', '2031-05-05 10:00+07', '2031-05-05 10:00+07', '2031-05-19 10:00+07', true),
         (h, 'basic', 0, 'approved', '2031-05-25 10:00+07', '2031-05-25 10:00+07', '2031-06-08 10:00+07', true),
         (h2, 'basic', 0, 'approved', '2031-06-15 10:00+07', '2031-06-15 10:00+07', '2031-06-29 10:00+07', true);
  insert into public.merchant_plan_payments(user_id, plan, amount_vnd, status, paid_at, valid_from, valid_until, is_admin_grant, grant_reason, granted_by)
  values (i, 'basic', 0, 'approved', '2031-05-10 10:00+07', '2031-05-10 10:00+07', '2031-06-10 10:00+07', true, 'Tặng thử nghiệm', admin);

  -- April
  r := public.admin_plan_lifecycle_at('2031-04-01', now_at);
  m := r -> 'current';
  if (m ->> 'paying_start')::int <> 2 then raise exception 'April paying_start % (want 2: A, C)', m ->> 'paying_start'; end if;
  if (m ->> 'new_paid')::int <> 1 then raise exception 'April new_paid % (want 1: B)', m ->> 'new_paid'; end if;
  if (m ->> 'churned')::int <> 1 then raise exception 'April churned % (want 1: C)', m ->> 'churned'; end if;

  -- May
  r := public.admin_plan_lifecycle_at('2031-05-15', now_at);
  m := r -> 'current';
  if (r ->> 'month') <> '2031-05-01' then raise exception 'month %', r ->> 'month'; end if;
  if (m ->> 'paying_start')::int <> 2 then raise exception 'May paying_start % (want 2: A, B)', m ->> 'paying_start'; end if;
  if (m ->> 'new_paid')::int <> 2 then raise exception 'May new_paid % (want 2: D, F)', m ->> 'new_paid'; end if;
  if (m ->> 'returned')::int <> 1 then raise exception 'May returned % (want 1: C)', m ->> 'returned'; end if;
  if (m ->> 'churned')::int <> 1 then raise exception 'May churned % (want 1: A; B renewed within grace)', m ->> 'churned'; end if;
  if (m ->> 'pending')::int <> 0 then raise exception 'May pending %', m ->> 'pending'; end if;
  if (m ->> 'grants')::int <> 1 then raise exception 'May grants % (want 1: I)', m ->> 'grants'; end if;
  if (r -> 'trials' ->> 'started')::int <> 3 or (r -> 'trials' ->> 'converted')::int <> 1
     or (r -> 'trials' ->> 'not_converted')::int <> 2 or (r -> 'trials' ->> 'in_trial')::int <> 0 then
    raise exception 'May trials % (want 3 started: F converted, G and H not)', r -> 'trials';
  end if;

  -- June (current month for the pinned "now")
  r := public.admin_plan_lifecycle_at('2031-06-01', now_at);
  m := r -> 'current';
  if (m ->> 'paying_start')::int <> 4 then raise exception 'June paying_start % (want 4: B, C, D, F)', m ->> 'paying_start'; end if;
  if (m ->> 'paying_end')::int <> 2 then raise exception 'June paying_end % (want 2 at "now": B, E)', m ->> 'paying_end'; end if;
  if (m ->> 'new_paid')::int <> 1 then raise exception 'June new_paid % (want 1: E, upgrade not counted twice)', m ->> 'new_paid'; end if;
  if (m ->> 'churned')::int <> 1 then raise exception 'June churned % (want 1: C)', m ->> 'churned'; end if;
  if (m ->> 'pending')::int <> 2 then raise exception 'June pending % (want 2: D, F)', m ->> 'pending'; end if;
  if (r -> 'trials' ->> 'started')::int <> 1 or (r -> 'trials' ->> 'in_trial')::int <> 1 then
    raise exception 'June trials % (want H2 still in trial)', r -> 'trials';
  end if;
  if jsonb_array_length(r -> 'months') <> 12 or (r -> 'months' -> 11 ->> 'month_start_date') <> '2031-06-01' then
    raise exception 'months list %', r -> 'months';
  end if;

  -- The admin function refuses an account without reports.view.
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.get_admin_plan_lifecycle('2026-12-01');
    raise exception 'a merchant could read the lifecycle report';
  exception when insufficient_privilege then n := n + 1;
  end;
  begin
    perform public.admin_plan_lifecycle_at('2026-12-01', now());
    raise exception 'a client could call the internal function';
  exception when insufficient_privilege then n := n + 1;
  end;
  if n <> 2 then raise exception 'permission checks %', n; end if;
  raise notice 'admin_plan_lifecycle: all checks passed';
end; $$;
rollback;
