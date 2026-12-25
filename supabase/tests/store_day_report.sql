-- Run only on GrowDesk Test after 202612040005_store_day_report.sql; everything is rolled back.
-- Checks the shift validation, the new columns and who may call the functions.
begin;

do $$
begin
  -- Valid: empty list, normal and overnight shifts.
  if not public.store_report_shifts_valid('[]') then raise exception 'empty list refused'; end if;
  if not public.store_report_shifts_valid('[{"name":"Ca sáng","start":"06:00","end":"14:00"},{"name":"Ca đêm","start":"22:00","end":"02:00"}]') then
    raise exception 'valid shifts refused';
  end if;
  -- Invalid shapes.
  if public.store_report_shifts_valid('{}') then raise exception 'object accepted'; end if;
  if public.store_report_shifts_valid('[{"name":"","start":"06:00","end":"14:00"}]') then raise exception 'empty name accepted'; end if;
  if public.store_report_shifts_valid('[{"name":"A","start":"6:00","end":"14:00"}]') then raise exception 'bad time accepted'; end if;
  if public.store_report_shifts_valid('[{"name":"A","start":"24:00","end":"14:00"}]') then raise exception '24:00 accepted'; end if;
  if public.store_report_shifts_valid('[{"name":"A","start":"08:00","end":"08:00"}]') then raise exception 'empty range accepted'; end if;
  if public.store_report_shifts_valid('[{"name":"A","start":"08:00","end":"09:00","x":1}]') then raise exception 'extra key accepted'; end if;
  if public.store_report_shifts_valid((select jsonb_agg(jsonb_build_object('name', 'Ca ' || i, 'start', '0' || i || ':00', 'end', '0' || i || ':30')) from generate_series(1, 7) i)) then
    raise exception '7 shifts accepted';
  end if;

  -- Columns and constraints.
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stores' and column_name = 'report_shifts') then raise exception 'stores.report_shifts missing'; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name = 'counter_payment_method') then raise exception 'orders.counter_payment_method missing'; end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_counter_payment_method_counter_only') then raise exception 'counter-only constraint missing'; end if;
  if not has_column_privilege('authenticated', 'public.stores', 'report_shifts', 'select') then raise exception 'members cannot read shifts'; end if;
  if has_column_privilege('anon', 'public.stores', 'report_shifts', 'select') then raise exception 'visitors can read shifts'; end if;

  -- Functions: clients pay a bill only with a method; only the owner check guards the shifts.
  if not has_function_privilege('authenticated', 'public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text)', 'execute') then raise exception 'new bill payment not granted'; end if;
  if has_function_privilege('authenticated', 'public.store_settle_table_bill(uuid, uuid, uuid[], text)', 'execute') then raise exception 'old bill payment still granted'; end if;
  if has_function_privilege('anon', 'public.store_set_report_shifts(uuid, jsonb)', 'execute') then raise exception 'anon can set shifts'; end if;
  if not has_function_privilege('authenticated', 'public.store_report_shifts_valid(jsonb)', 'execute') then raise exception 'check function not executable by members'; end if;
  if strpos(pg_get_functiondef('public.store_set_report_shifts(uuid, jsonb)'::regprocedure), 'array[''owner'']') = 0 then raise exception 'shifts not owner only'; end if;
  -- Since 202612060001 the entry point checks payments.collect and calls the _base function, which
  -- still reuses the bill checks of store_settle_table_bill.
  if strpos(pg_get_functiondef('public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text)'::regprocedure), 'payments.collect') = 0
    or strpos(pg_get_functiondef('public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text)'::regprocedure), 'public.store_settle_table_bill_paid_with_base(') = 0 then
    raise exception 'payment entry point does not check payments.collect';
  end if;
  if strpos(pg_get_functiondef('public.store_settle_table_bill_paid_with_base(uuid, uuid, uuid[], text, text)'::regprocedure), 'public.store_settle_table_bill(') = 0 then raise exception 'new payment does not reuse the bill checks'; end if;
end;
$$;

-- An anonymous caller gets nothing.
set local role anon;
do $$
begin
  perform public.store_set_report_shifts(gen_random_uuid(), '[]');
  raise exception 'anon set shifts';
exception when insufficient_privilege then null;
end;
$$;
reset role;

select 'store_day_report: all checks passed' as result;
rollback;
