-- End-of-day report for food stores (/dashboard/end-of-day):
--   1. stores.report_shifts: the store's shifts as fixed time ranges (Vietnam time), at most 6, e.g.
--      [{"name":"Ca sáng","start":"06:00","end":"14:00"}]. end < start is an overnight shift. Read by
--      store members, written only by the owner through store_set_report_shifts.
--   2. orders.counter_payment_method: how a dine-in bill ("pay_at_counter") was actually paid, cash or
--      bank transfer, so the day's cash can be reconciled. Older bills stay null ("not recorded").
--   3. store_settle_table_bill_paid_with(): the table bill payment with that choice. It calls
--      store_settle_table_bill (202612020005, unchanged) and records the method in the same
--      transaction; the 4-argument function is no longer callable directly by clients.
begin;

-- ---------------------------------------------------------------------------
-- 1. Shifts
create function public.store_report_shifts_valid(shifts jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(shifts) = 'array'
    and jsonb_array_length(shifts) <= 6
    and not exists (
      select 1 from jsonb_array_elements(shifts) s
      where jsonb_typeof(s) <> 'object'
        or (select count(*) from jsonb_object_keys(s)) <> 3
        or jsonb_typeof(s -> 'name') <> 'string'
        or char_length(btrim(s ->> 'name')) not between 1 and 40
        or coalesce(s ->> 'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or coalesce(s ->> 'end', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or s ->> 'start' = s ->> 'end'
    );
$$;

alter table public.stores
  add column report_shifts jsonb not null default '[]'::jsonb
  constraint stores_report_shifts_valid check (public.store_report_shifts_valid(report_shifts));
-- stores is readable column by column (202611180035): members read the shifts; storefront visitors do not.
grant select (report_shifts) on public.stores to authenticated;

create function public.store_set_report_shifts(p_store_id uuid, p_shifts jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_shifts is null or not public.store_report_shifts_valid(p_shifts) then
    raise exception 'invalid shifts' using errcode = '22023';
  end if;
  update public.stores set report_shifts = p_shifts where id = p_store_id;
end;
$$;
revoke all on function public.store_set_report_shifts(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.store_set_report_shifts(uuid, jsonb) to authenticated;
-- store_report_shifts_valid keeps the default EXECUTE for everyone: a check constraint runs as the
-- role writing the row, and every update of stores (order hours, admin service role...) evaluates it.

-- ---------------------------------------------------------------------------
-- 2. How a dine-in bill was paid
alter table public.orders
  add column counter_payment_method text
  constraint orders_counter_payment_method_check check (counter_payment_method in ('cash', 'bank_transfer')),
  add constraint orders_counter_payment_method_counter_only check (counter_payment_method is null or payment_method = 'pay_at_counter');

-- ---------------------------------------------------------------------------
-- 3. Table bill payment with the method
create function public.store_settle_table_bill_paid_with(
  p_store_id uuid, p_table_id uuid, p_order_ids uuid[], p_counter_method text, p_promotion_code text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_counter_method is null or p_counter_method not in ('cash', 'bank_transfer') then
    raise exception 'invalid payment method' using errcode = '22023';
  end if;
  -- Same checks as before (store member, bill unchanged, coupon); it runs as the caller's session.
  v_result := public.store_settle_table_bill(p_store_id, p_table_id, p_order_ids, p_promotion_code);
  -- A bill paid again (double click) keeps the method recorded the first time.
  update public.orders
  set counter_payment_method = p_counter_method
  where store_id = p_store_id and id = any (p_order_ids)
    and payment_method = 'pay_at_counter' and payment_status = 'paid' and counter_payment_method is null;
  return v_result || jsonb_build_object('counter_payment_method', p_counter_method);
end;
$$;
revoke all on function public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text) from public, anon, authenticated;
grant execute on function public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text) to authenticated;
-- Clients pay a bill only with a method from now on.
revoke execute on function public.store_settle_table_bill(uuid, uuid, uuid[], text) from authenticated;

notify pgrst, 'reload schema';
commit;

-- Rollback:
--   grant execute on function public.store_settle_table_bill(uuid, uuid, uuid[], text) to authenticated;
--   drop function public.store_settle_table_bill_paid_with(uuid, uuid, uuid[], text, text);
--   alter table public.orders drop column counter_payment_method;
--   drop function public.store_set_report_shifts(uuid, jsonb);
--   alter table public.stores drop column report_shifts;
--   drop function public.store_report_shifts_valid(jsonb);
