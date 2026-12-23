-- Profit management, phase 1 (2026-12-23): dish costs, operating expenses, refunds after completion
-- and a ledger of recognised sales, for the store owner on a plan with the "finance" feature.
--
-- Ledger (public.financial_entries)
--   * An order is recognised when status = 'completed' and payment_status = 'paid' (cash orders are
--     marked paid on completion by orders_mark_cash_paid_on_completion; transfer orders may be paid
--     earlier). Creating an order records nothing.
--   * finance_post_order() computes what the ledger should hold for the order now and writes only the
--     difference with what it already holds (one row per changed line). Running it again writes
--     nothing, so repeated status updates cannot count an order twice. A per-order advisory lock
--     serialises concurrent runs.
--   * Rows are never updated: a cancelled recognised order or a refund adds rows with negative
--     amounts, dated when that happens, so a closed day keeps its figures.
--   * The unit cost of each dish is copied into the ledger when the order is recognised; changing a
--     cost later does not change past sales. Lines sold before a cost was declared are counted in
--     uncosted_qty; finance_fill_missing_costs() fills them, dated on their original day.
--   * Revenue of a line = gross - discount - refund + delivery_fee. The discount is the part funded
--     by the store: a GrowDesk-sponsored loyalty voucher (settlement_sponsored) is paid back to the
--     store, so it stays revenue (sponsored_vnd records it).
--   * If posting fails, the order update still goes through and the order is queued in
--     finance_resync_queue; a cron job retries it every 10 minutes. finance_reconcile() compares the
--     ledger with the orders and repairs differences.
-- Everything is read through owner-only RPCs; no table is writable by the browser.

begin;

-- ---------------------------------------------------------------------------
-- Plan feature "finance" (Gói Nâng cao)
-- ---------------------------------------------------------------------------
alter table public.service_plans drop constraint service_plans_features_check;
alter table public.service_plans add constraint service_plans_features_check
  check (features <@ array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import', 'finance']::text[]);

CREATE OR REPLACE FUNCTION public.store_plan_features(target_store uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when public.is_platform_admin() then array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import', 'finance']::text[]
    when not exists (select 1 from public.stores s where s.id = target_store and public.has_store_role(s.id)) then '{}'::text[]
    when (select s.billing_owner_id from public.stores s where s.id = target_store) is null
      then array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import', 'finance']::text[]
    else coalesce((
      select sp.features from public.service_plans sp
      where sp.code = public.merchant_current_plan((select s.billing_owner_id from public.stores s where s.id = target_store))
    ), '{}'::text[])
  end;
$function$;

update public.service_plans
set features = array(select distinct f from unnest(features || array['finance']) f order by f)
where code = 'plus';

update public.service_plans
set highlights = highlights || array['Quản lý lợi nhuận, giá vốn và chi phí']
where code = 'plus' and not ('Quản lý lợi nhuận, giá vốn và chi phí' = any (highlights));

-- Owner of the store, on a plan with the finance feature.
create or replace function public.finance_can_access(p_store uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_store is not null
    and public.has_store_role(p_store, array['owner']::public.store_member_role[])
    and public.merchant_plan_has_feature(p_store, 'finance');
$$;
revoke all on function public.finance_can_access(uuid) from public, anon;
grant execute on function public.finance_can_access(uuid) to authenticated;

create or replace function public.finance_require_access(p_store uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.finance_can_access(p_store) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.finance_require_access(uuid) from public, anon, authenticated;

-- Vietnam calendar day of a moment.
create or replace function public.finance_business_date(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select (p_at at time zone 'Asia/Ho_Chi_Minh')::date;
$$;
revoke all on function public.finance_business_date(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Dish costs and their history
-- ---------------------------------------------------------------------------
create table if not exists public.product_costs (
  product_id uuid primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  unit_cost_vnd bigint not null check (unit_cost_vnd between 0 and 100000000),
  method text not null default 'direct' check (method in ('direct', 'recipe')),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (product_id, store_id) references public.products (id, store_id) on delete cascade
);
create index if not exists product_costs_store_idx on public.product_costs (store_id);

create table if not exists public.product_cost_history (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null,
  product_name text not null,
  old_cost_vnd bigint,
  new_cost_vnd bigint,
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists product_cost_history_store_idx on public.product_cost_history (store_id, changed_at desc, id desc);
create index if not exists product_cost_history_product_idx on public.product_cost_history (product_id, changed_at desc);

create or replace function public.record_product_cost_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.product_costs := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and old.unit_cost_vnd = new.unit_cost_vnd then return null; end if;
  insert into public.product_cost_history (store_id, product_id, product_name, old_cost_vnd, new_cost_vnd, changed_by)
  values (v_row.store_id, v_row.product_id,
    coalesce((select p.name from public.products p where p.id = v_row.product_id), 'Món đã xóa'),
    case when tg_op <> 'INSERT' then old.unit_cost_vnd end,
    case when tg_op <> 'DELETE' then new.unit_cost_vnd end,
    auth.uid());
  return null;
end;
$$;
revoke all on function public.record_product_cost_change() from public, anon, authenticated;
drop trigger if exists product_costs_history on public.product_costs;
create trigger product_costs_history after insert or update or delete on public.product_costs
  for each row execute function public.record_product_cost_change();

drop trigger if exists product_costs_set_updated_at on public.product_costs;
create trigger product_costs_set_updated_at before update on public.product_costs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Operating expenses
-- ---------------------------------------------------------------------------
create table if not exists public.store_expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  amount_vnd bigint not null check (amount_vnd between 1 and 100000000000),
  category text not null check (category in ('ingredients', 'payroll', 'rent', 'utilities', 'internet',
    'packaging', 'marketing', 'delivery', 'payment_fees', 'other')),
  spent_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  receipt_path text unique,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists store_expenses_store_day_idx on public.store_expenses (store_id, spent_on desc, created_at desc);
create index if not exists store_expenses_store_category_idx on public.store_expenses (store_id, category, spent_on);

drop trigger if exists store_expenses_set_updated_at on public.store_expenses;
create trigger store_expenses_set_updated_at before update on public.store_expenses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Refunds recorded after an order was completed (bookkeeping only; no money is moved)
-- ---------------------------------------------------------------------------
create table if not exists public.order_adjustments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  kind text not null default 'refund' check (kind in ('refund')),
  amount_vnd bigint not null check (amount_vnd > 0),
  reason text not null check (char_length(btrim(reason)) between 3 and 250),
  request_key uuid not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade,
  unique (store_id, request_key)
);
create index if not exists order_adjustments_order_idx on public.order_adjustments (order_id);
create index if not exists order_adjustments_store_idx on public.order_adjustments (store_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Ledger
-- ---------------------------------------------------------------------------
create table if not exists public.financial_entries (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null,
  -- 'item': one dish line of the order; 'order': the order itself (count, delivery fee, rounding of refunds).
  line text not null check (line in ('item', 'order')),
  order_item_id uuid,
  product_id uuid,
  product_name text,
  order_count integer not null default 0,
  quantity integer not null default 0,
  gross_vnd bigint not null default 0,
  discount_vnd bigint not null default 0,
  refund_vnd bigint not null default 0,
  delivery_fee_vnd bigint not null default 0,
  sponsored_vnd bigint not null default 0,
  cost_vnd bigint not null default 0,
  uncosted_qty integer not null default 0,
  reason text not null check (reason in ('recognize', 'reverse', 'adjust', 'cost_fill')),
  recognized_at timestamptz not null,
  business_date date not null,
  created_at timestamptz not null default now(),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade,
  check ((line = 'item') = (order_item_id is not null))
);
create index if not exists financial_entries_store_day_idx on public.financial_entries (store_id, business_date);
create index if not exists financial_entries_order_idx on public.financial_entries (order_id, line, order_item_id);
create index if not exists financial_entries_uncosted_idx on public.financial_entries (store_id, order_id) where uncosted_qty <> 0;

-- Ledger rows are never changed; corrections are new rows.
create or replace function public.financial_entries_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'financial entries cannot be changed' using errcode = '42501';
end;
$$;
revoke all on function public.financial_entries_immutable() from public, anon, authenticated;
drop trigger if exists financial_entries_immutable on public.financial_entries;
create trigger financial_entries_immutable before update on public.financial_entries
  for each row execute function public.financial_entries_immutable();

create table if not exists public.finance_resync_queue (
  order_id uuid primary key references public.orders (id) on delete cascade,
  store_id uuid not null,
  error text not null default '',
  attempts integer not null default 1,
  failed_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Posting
-- ---------------------------------------------------------------------------
-- p_at: date of the new rows (default now). p_refill: also give a cost to lines recognised without one.
create or replace function public.finance_post_order(p_order uuid, p_at timestamptz default null, p_refill boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders%rowtype;
  v_on boolean;
  v_at timestamptz := coalesce(p_at, clock_timestamp());
  v_line_at timestamptz;
  v_sponsored bigint := 0;
  v_discount bigint := 0;
  v_refund bigint := 0;
  v_delivery bigint := 0;
  v_items_gross bigint := 0;
  v_items_count integer := 0;
  v_base bigint := 0;
  v_given_discount bigint := 0;
  v_given_refund bigint := 0;
  v_index integer := 0;
  v_unit bigint;
  v_rows integer := 0;
  it record;
  prev record;
  t_qty integer; t_gross bigint; t_disc bigint; t_ref bigint; t_cost bigint; t_uncosted integer;
  t_count integer; t_delivery bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_order::text, 7193));
  select * into o from public.orders where id = p_order;
  if not found then return 0; end if;

  v_on := o.status = 'completed' and o.payment_status = 'paid';
  select coalesce(sum(oi.unit_price_snapshot_vnd * oi.quantity), 0), count(*)
    into v_items_gross, v_items_count
  from public.order_items oi where oi.order_id = o.id and oi.store_id = o.store_id;

  if v_on then
    if o.promotion_code is not null then
      select s.amount into v_sponsored
      from public.settlement_sponsored s
      join public.loyalty_vouchers v on v.code = s.voucher
      where v.code = o.promotion_code and v.shop = o.store_id and v.used_order = o.id and s.amount = o.discount_vnd;
      v_sponsored := coalesce(v_sponsored, 0);
    end if;
    v_discount := greatest(least(coalesce(o.discount_vnd, 0), v_items_gross) - v_sponsored, 0);
    v_delivery := coalesce(o.delivery_fee_vnd, 0);
    v_refund := least(coalesce((select sum(a.amount_vnd) from public.order_adjustments a
      where a.order_id = o.id and a.kind = 'refund'), 0), greatest(o.total_vnd, 0));
    v_base := v_items_gross - v_discount + v_delivery;
  end if;

  -- Dish lines. The store discount is shared in proportion to each line's price, the refund in
  -- proportion to what each line brought in; rounding goes to the last line / the order line.
  for it in
    select oi.id, oi.product_id, oi.product_name_snapshot, oi.quantity, oi.unit_price_snapshot_vnd * oi.quantity as gross
    from public.order_items oi
    where oi.order_id = o.id and oi.store_id = o.store_id
    order by oi.created_at, oi.id
  loop
    v_index := v_index + 1;
    select coalesce(sum(e.quantity), 0)::integer as q, coalesce(sum(e.gross_vnd), 0)::bigint as g,
      coalesce(sum(e.discount_vnd), 0)::bigint as d, coalesce(sum(e.refund_vnd), 0)::bigint as r,
      coalesce(sum(e.cost_vnd), 0)::bigint as c, coalesce(sum(e.uncosted_qty), 0)::integer as u,
      max(e.recognized_at) filter (where e.reason = 'recognize') as first_at
      into prev
    from public.financial_entries e
    where e.order_id = o.id and e.line = 'item' and e.order_item_id = it.id;

    if v_on then
      t_qty := it.quantity;
      t_gross := it.gross;
      t_disc := case when v_index = v_items_count then v_discount - v_given_discount
        when v_items_gross > 0 then floor(v_discount::numeric * it.gross / v_items_gross)::bigint else 0 end;
      v_given_discount := v_given_discount + t_disc;
      t_ref := case when v_base > 0 then floor(v_refund::numeric * (it.gross - t_disc) / v_base)::bigint else 0 end;
      v_given_refund := v_given_refund + t_ref;

      v_unit := null;
      if prev.q > 0 and not (p_refill and prev.u > 0) then
        -- Already recognised: keep the cost taken at that time.
        t_cost := prev.c; t_uncosted := prev.u;
      else
        select pc.unit_cost_vnd into v_unit from public.product_costs pc
        where pc.product_id = it.product_id and pc.store_id = o.store_id;
        if v_unit is not null then
          t_cost := v_unit * it.quantity; t_uncosted := 0;
        elsif prev.q > 0 then
          t_cost := prev.c; t_uncosted := prev.u;
        else
          t_cost := 0; t_uncosted := it.quantity;
        end if;
      end if;
    else
      t_qty := 0; t_gross := 0; t_disc := 0; t_ref := 0; t_cost := 0; t_uncosted := 0;
    end if;

    if row(t_qty - prev.q, t_gross - prev.g, t_disc - prev.d, t_ref - prev.r, t_cost - prev.c, t_uncosted - prev.u)
      is distinct from row(0, 0::bigint, 0::bigint, 0::bigint, 0::bigint, 0) then
      v_line_at := case when p_refill and prev.q > 0 and t_qty = prev.q and t_gross = prev.g and t_disc = prev.d and t_ref = prev.r
        then coalesce(prev.first_at, v_at) else v_at end;
      insert into public.financial_entries (store_id, order_id, line, order_item_id, product_id, product_name,
        quantity, gross_vnd, discount_vnd, refund_vnd, cost_vnd, uncosted_qty, reason, recognized_at, business_date)
      values (o.store_id, o.id, 'item', it.id, it.product_id, it.product_name_snapshot,
        t_qty - prev.q, t_gross - prev.g, t_disc - prev.d, t_ref - prev.r, t_cost - prev.c, t_uncosted - prev.u,
        case when prev.q = 0 and t_qty > 0 then 'recognize'
          when t_qty = 0 and prev.q > 0 then 'reverse'
          when v_line_at is distinct from v_at then 'cost_fill'
          else 'adjust' end,
        v_line_at, public.finance_business_date(v_line_at));
      v_rows := v_rows + 1;
    end if;
  end loop;

  -- Lines whose dish row no longer exists are cancelled out.
  for prev in
    select e.order_item_id, max(e.product_id::text)::uuid as product_id, max(e.product_name) as product_name,
      sum(e.quantity)::integer as q, sum(e.gross_vnd)::bigint as g, sum(e.discount_vnd)::bigint as d,
      sum(e.refund_vnd)::bigint as r, sum(e.cost_vnd)::bigint as c, sum(e.uncosted_qty)::integer as u
    from public.financial_entries e
    where e.order_id = o.id and e.line = 'item'
      and not exists (select 1 from public.order_items oi where oi.id = e.order_item_id and oi.order_id = o.id)
    group by e.order_item_id
    having sum(e.quantity) <> 0 or sum(e.gross_vnd) <> 0 or sum(e.discount_vnd) <> 0 or sum(e.refund_vnd) <> 0
      or sum(e.cost_vnd) <> 0 or sum(e.uncosted_qty) <> 0
  loop
    insert into public.financial_entries (store_id, order_id, line, order_item_id, product_id, product_name,
      quantity, gross_vnd, discount_vnd, refund_vnd, cost_vnd, uncosted_qty, reason, recognized_at, business_date)
    values (o.store_id, o.id, 'item', prev.order_item_id, prev.product_id, prev.product_name,
      -prev.q, -prev.g, -prev.d, -prev.r, -prev.c, -prev.u, 'reverse', v_at, public.finance_business_date(v_at));
    v_rows := v_rows + 1;
  end loop;

  -- The order line.
  select coalesce(sum(e.order_count), 0)::integer as n, coalesce(sum(e.delivery_fee_vnd), 0)::bigint as f,
    coalesce(sum(e.refund_vnd), 0)::bigint as r, coalesce(sum(e.sponsored_vnd), 0)::bigint as s
    into prev
  from public.financial_entries e where e.order_id = o.id and e.line = 'order';
  t_count := case when v_on then 1 else 0 end;
  t_delivery := v_delivery;
  t_ref := v_refund - v_given_refund;
  if row(t_count - prev.n, t_delivery - prev.f, t_ref - prev.r, v_sponsored - prev.s)
    is distinct from row(0, 0::bigint, 0::bigint, 0::bigint) then
    insert into public.financial_entries (store_id, order_id, line, order_count, delivery_fee_vnd, refund_vnd,
      sponsored_vnd, reason, recognized_at, business_date)
    values (o.store_id, o.id, 'order', t_count - prev.n, t_delivery - prev.f, t_ref - prev.r, v_sponsored - prev.s,
      case when prev.n = 0 and t_count = 1 then 'recognize' when prev.n > 0 and t_count = 0 then 'reverse' else 'adjust' end,
      v_at, public.finance_business_date(v_at));
    v_rows := v_rows + 1;
  end if;

  delete from public.finance_resync_queue where order_id = o.id;
  return v_rows;
end;
$$;
revoke all on function public.finance_post_order(uuid, timestamptz, boolean) from public, anon, authenticated;

-- Posting never blocks the order update: a failure is queued and retried.
create or replace function public.finance_orders_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if row(old.status, old.payment_status, old.subtotal_vnd, old.discount_vnd, old.delivery_fee_vnd, old.total_vnd)
    is not distinct from row(new.status, new.payment_status, new.subtotal_vnd, new.discount_vnd, new.delivery_fee_vnd, new.total_vnd) then
    return null;
  end if;
  if not ((old.status = 'completed' and old.payment_status = 'paid') or (new.status = 'completed' and new.payment_status = 'paid')) then
    return null;
  end if;
  begin
    perform public.finance_post_order(new.id);
  exception when others then
    insert into public.finance_resync_queue (order_id, store_id, error)
    values (new.id, new.store_id, left(sqlerrm, 500))
    on conflict (order_id) do update set error = excluded.error, failed_at = now(),
      attempts = public.finance_resync_queue.attempts + 1;
  end;
  return null;
end;
$$;
revoke all on function public.finance_orders_changed() from public, anon, authenticated;
drop trigger if exists finance_orders_changed on public.orders;
create trigger finance_orders_changed
  after update of status, payment_status, subtotal_vnd, discount_vnd, delivery_fee_vnd, total_vnd on public.orders
  for each row execute function public.finance_orders_changed();

-- Cron: retry queued orders.
create or replace function public.finance_resync_pending()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  q record;
  v_done integer := 0;
begin
  for q in select order_id from public.finance_resync_queue order by failed_at limit 200 loop
    begin
      perform public.finance_post_order(q.order_id);
      v_done := v_done + 1;
    exception when others then
      update public.finance_resync_queue set error = left(sqlerrm, 500), failed_at = now(), attempts = attempts + 1
      where order_id = q.order_id;
    end;
  end loop;
  return v_done;
end;
$$;
revoke all on function public.finance_resync_pending() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Owner actions
-- ---------------------------------------------------------------------------
-- p_items: [{"product_id": "...", "unit_cost_vnd": 22000 | null}] (null removes the cost).
create or replace function public.finance_set_product_costs(p_store uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  v_product uuid;
  v_cost bigint;
  v_changed integer := 0;
  v_count integer;
begin
  perform public.finance_require_access(p_store);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'invalid costs' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    v_product := (item ->> 'product_id')::uuid;
    if not exists (select 1 from public.products p where p.id = v_product and p.store_id = p_store) then
      raise exception 'product not found' using errcode = 'P0002';
    end if;
    if item -> 'unit_cost_vnd' is null or item -> 'unit_cost_vnd' = 'null'::jsonb then
      delete from public.product_costs where product_id = v_product and store_id = p_store;
    else
      v_cost := (item ->> 'unit_cost_vnd')::bigint;
      if v_cost < 0 or v_cost > 100000000 then raise exception 'invalid cost' using errcode = '22023'; end if;
      insert into public.product_costs (product_id, store_id, unit_cost_vnd, updated_by)
      values (v_product, p_store, v_cost, auth.uid())
      on conflict (product_id) do update set unit_cost_vnd = excluded.unit_cost_vnd, updated_by = excluded.updated_by
      where public.product_costs.unit_cost_vnd is distinct from excluded.unit_cost_vnd;
    end if;
    get diagnostics v_count = row_count;
    v_changed := v_changed + v_count;
  end loop;
  return v_changed;
end;
$$;
revoke all on function public.finance_set_product_costs(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finance_set_product_costs(uuid, jsonb) to authenticated;

-- Gives a cost to dish lines sold before their dish had one. Returns the number of orders changed.
create or replace function public.finance_fill_missing_costs(p_store uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_orders integer := 0;
begin
  perform public.finance_require_access(p_store);
  for r in
    select e.order_id from public.financial_entries e
    where e.store_id = p_store and e.uncosted_qty <> 0
    group by e.order_id having sum(e.uncosted_qty) > 0
    limit 5000
  loop
    if public.finance_post_order(r.order_id, null, true) > 0 then v_orders := v_orders + 1; end if;
  end loop;
  return v_orders;
end;
$$;
revoke all on function public.finance_fill_missing_costs(uuid) from public, anon, authenticated;
grant execute on function public.finance_fill_missing_costs(uuid) to authenticated;

create or replace function public.finance_save_expense(
  p_store uuid, p_id uuid, p_title text, p_amount bigint, p_category text, p_spent_on date,
  p_note text default '', p_receipt_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.store_expenses;
  v_id uuid;
  v_path text := nullif(btrim(coalesce(p_receipt_path, '')), '');
  v_today date := public.finance_business_date(now());
begin
  perform public.finance_require_access(p_store);
  if p_spent_on is null or p_spent_on < date '2020-01-01' or p_spent_on > v_today + 31 then
    raise exception 'invalid date' using errcode = '22023';
  end if;
  if v_path is not null and (
    v_path !~ ('^' || p_store::text || '/[0-9a-f-]{36}\.(webp|jpg|png|pdf)$')
    or not exists (select 1 from storage.objects so where so.bucket_id = 'store-finance-receipts' and so.name = v_path)
  ) then
    raise exception 'invalid receipt' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.store_expenses (store_id, title, amount_vnd, category, spent_on, note, receipt_path, created_by, updated_by)
    values (p_store, btrim(p_title), p_amount, p_category, p_spent_on, btrim(coalesce(p_note, '')), v_path, auth.uid(), auth.uid())
    returning id into v_id;
    return jsonb_build_object('id', v_id, 'old_receipt', null);
  end if;
  select * into v_old from public.store_expenses where id = p_id and store_id = p_store for update;
  if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
  update public.store_expenses
  set title = btrim(p_title), amount_vnd = p_amount, category = p_category, spent_on = p_spent_on,
    note = btrim(coalesce(p_note, '')), receipt_path = v_path, updated_by = auth.uid()
  where id = p_id;
  return jsonb_build_object('id', p_id,
    'old_receipt', case when v_old.receipt_path is distinct from v_path then v_old.receipt_path end);
end;
$$;
revoke all on function public.finance_save_expense(uuid, uuid, text, bigint, text, date, text, text) from public, anon, authenticated;
grant execute on function public.finance_save_expense(uuid, uuid, text, bigint, text, date, text, text) to authenticated;

-- Returns the receipt path of the deleted expense (the server removes the file).
create or replace function public.finance_delete_expense(p_store uuid, p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  perform public.finance_require_access(p_store);
  delete from public.store_expenses where id = p_id and store_id = p_store returning receipt_path into v_path;
  if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
  return v_path;
end;
$$;
revoke all on function public.finance_delete_expense(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finance_delete_expense(uuid, uuid) to authenticated;

-- Records a refund on a completed, paid order. The same request key twice records it once.
create or replace function public.finance_record_refund(p_store uuid, p_order_code text, p_amount bigint, p_reason text, p_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders%rowtype;
  v_refunded bigint;
begin
  perform public.finance_require_access(p_store);
  if p_key is null or p_amount is null or p_amount <= 0 or char_length(btrim(coalesce(p_reason, ''))) not between 3 and 250 then
    raise exception 'invalid refund' using errcode = '22023';
  end if;
  select * into o from public.orders
  where store_id = p_store and public_code = upper(btrim(coalesce(p_order_code, '')))
  for update;
  if not found then raise exception 'order not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.order_adjustments a where a.store_id = p_store and a.request_key = p_key) then
    return jsonb_build_object('order_id', o.id, 'duplicate', true);
  end if;
  if o.status <> 'completed' or o.payment_status <> 'paid' then
    raise exception 'order is not completed' using errcode = '22023';
  end if;
  select coalesce(sum(a.amount_vnd), 0) into v_refunded from public.order_adjustments a where a.order_id = o.id and a.kind = 'refund';
  if v_refunded + p_amount > o.total_vnd then
    raise exception 'refund exceeds order total' using errcode = '22023';
  end if;
  insert into public.order_adjustments (store_id, order_id, kind, amount_vnd, reason, request_key, created_by)
  values (p_store, o.id, 'refund', p_amount, btrim(p_reason), p_key, auth.uid());
  insert into public.store_order_events (store_id, order_id, event_type, old_value, new_value, actor_id)
  values (p_store, o.id, 'refund', v_refunded::text, (v_refunded + p_amount)::text, auth.uid());
  perform public.finance_post_order(o.id);
  return jsonb_build_object('order_id', o.id, 'duplicate', false, 'refunded', v_refunded + p_amount);
end;
$$;
revoke all on function public.finance_record_refund(uuid, text, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.finance_record_refund(uuid, text, bigint, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
create or replace function public.finance_check_range(p_from date, p_to date, p_max_days integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > p_max_days then
    raise exception 'invalid range' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.finance_check_range(date, date, integer) from public, anon, authenticated;

-- Totals, a series by day (by month past 62 days) and expenses by category.
create or replace function public.finance_summary(p_store uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_bucket text := case when p_to - p_from > 62 then 'month' else 'day' end;
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  perform public.finance_check_range(p_from, p_to, 366);
  with e as (
    select e.business_date as d,
      sum(e.order_count) as orders, sum(e.quantity) as qty, sum(e.gross_vnd) as gross, sum(e.discount_vnd) as discount,
      sum(e.refund_vnd) as refund, sum(e.delivery_fee_vnd) as delivery, sum(e.sponsored_vnd) as sponsored,
      sum(e.cost_vnd) as cost, sum(e.uncosted_qty) as uncosted
    from public.financial_entries e
    where e.store_id = p_store and e.business_date between p_from and p_to
    group by e.business_date
  ), x as (
    select x.spent_on as d, x.category, sum(x.amount_vnd) as amount, count(*) as n
    from public.store_expenses x
    where x.store_id = p_store and x.spent_on between p_from and p_to
    group by x.spent_on, x.category
  ), buckets as (
    select k::date as k
    from generate_series(date_trunc(v_bucket, p_from::timestamp), p_to::timestamp,
      case when v_bucket = 'month' then interval '1 month' else interval '1 day' end) k
  )
  select jsonb_build_object(
    'bucket', v_bucket,
    'totals', (select jsonb_build_object(
      'orders', coalesce(sum(orders), 0), 'quantity', coalesce(sum(qty), 0),
      'gross', coalesce(sum(gross), 0), 'discount', coalesce(sum(discount), 0), 'refund', coalesce(sum(refund), 0),
      'delivery', coalesce(sum(delivery), 0), 'sponsored', coalesce(sum(sponsored), 0),
      'revenue', coalesce(sum(gross - discount - refund + delivery), 0),
      'cost', coalesce(sum(cost), 0), 'uncosted', coalesce(sum(uncosted), 0)) from e),
    'expenses', (select coalesce(sum(amount), 0) from x),
    'expense_count', (select coalesce(sum(n), 0) from x),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'amount', c.amount) order by c.amount desc)
      from (select category, sum(amount) as amount from x group by category) c), '[]'::jsonb),
    'series', coalesce((select jsonb_agg(jsonb_build_object(
        'date', b.k,
        'orders', coalesce(se.orders, 0),
        'revenue', coalesce(se.revenue, 0),
        'cost', coalesce(se.cost, 0),
        'expenses', coalesce(sx.amount, 0)) order by b.k)
      from buckets b
      left join (select date_trunc(v_bucket, d::timestamp)::date as k, sum(orders) as orders,
          sum(gross - discount - refund + delivery) as revenue, sum(cost) as cost
        from e group by 1) se on se.k = b.k
      left join (select date_trunc(v_bucket, d::timestamp)::date as k, sum(amount) as amount from x group by 1) sx on sx.k = b.k
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.finance_summary(uuid, date, date) from public, anon, authenticated;
grant execute on function public.finance_summary(uuid, date, date) to authenticated;

-- Profit by dish. p_sort: profit_desc, profit_asc, quantity_desc, margin_desc, revenue_desc.
create or replace function public.finance_dishes(
  p_store uuid, p_from date, p_to date, p_sort text default 'profit_desc', p_limit integer default 50, p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 5000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  perform public.finance_check_range(p_from, p_to, 366);
  with lines as (
    select coalesce(e.product_id::text, 'name:' || coalesce(e.product_name, '')) as k, e.product_id,
      e.product_name, e.recognized_at, e.quantity, e.gross_vnd - e.discount_vnd - e.refund_vnd as revenue,
      e.cost_vnd, e.uncosted_qty
    from public.financial_entries e
    where e.store_id = p_store and e.line = 'item' and e.business_date between p_from and p_to
  ), grouped as (
    select l.k, max(l.product_id::text)::uuid as product_id,
      (array_agg(l.product_name order by l.recognized_at desc))[1] as sold_name,
      sum(l.quantity)::bigint as quantity, sum(l.revenue)::bigint as revenue, sum(l.cost_vnd)::bigint as cost,
      sum(l.revenue - l.cost_vnd)::bigint as profit, sum(l.uncosted_qty)::bigint as uncosted
    from lines l group by l.k
    having sum(l.quantity) <> 0 or sum(l.revenue) <> 0 or sum(l.cost_vnd) <> 0
  ), dishes as (
    -- The current dish name when the dish still exists, else the name it was sold under.
    select g.*, coalesce(p.name, g.sold_name) as name,
      case when g.revenue > 0 then round(g.profit::numeric * 100 / g.revenue, 2) end as margin
    from grouped g
    left join public.products p on p.id = g.product_id and p.store_id = p_store
  ), ranked as (
    select d.*, count(*) over () as total,
      row_number() over (order by
        case when p_sort = 'profit_asc' then d.profit end asc nulls last,
        case when p_sort = 'quantity_desc' then d.quantity end desc nulls last,
        case when p_sort = 'margin_desc' then d.margin end desc nulls last,
        case when p_sort = 'revenue_desc' then d.revenue end desc nulls last,
        case when p_sort not in ('profit_asc', 'quantity_desc', 'margin_desc', 'revenue_desc') then d.profit end desc nulls last,
        d.name, d.k) as ord
    from dishes d
  )
  select jsonb_build_object(
    'total', coalesce((select max(total) from ranked), 0),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('product_id', r.product_id, 'name', r.name, 'quantity', r.quantity,
      'revenue', r.revenue, 'cost', r.cost, 'profit', r.profit, 'margin', r.margin, 'uncosted', r.uncosted) order by r.ord)
      from ranked r where r.ord > v_offset and r.ord <= v_offset + v_limit), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.finance_dishes(uuid, date, date, text, integer, integer) from public, anon, authenticated;
grant execute on function public.finance_dishes(uuid, date, date, text, integer, integer) to authenticated;

-- Expenses page: one page of rows with the total and the split by category for the same filter.
create or replace function public.finance_expenses(
  p_store uuid, p_from date, p_to date, p_category text default null, p_search text default '',
  p_limit integer default 20, p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 5000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_like text := '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  perform public.finance_check_range(p_from, p_to, 3660);
  with f as (
    select x.* from public.store_expenses x
    where x.store_id = p_store and x.spent_on between p_from and p_to
      and (nullif(p_category, '') is null or x.category = p_category)
      and (btrim(coalesce(p_search, '')) = '' or x.title ilike v_like or x.note ilike v_like)
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'amount', (select coalesce(sum(amount_vnd), 0) from f),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'amount', c.amount, 'count', c.n) order by c.amount desc)
      from (select category, sum(amount_vnd) as amount, count(*) as n from f group by category) c), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'title', r.title, 'amount_vnd', r.amount_vnd, 'category', r.category, 'spent_on', r.spent_on,
        'note', r.note, 'receipt_path', r.receipt_path, 'created_at', r.created_at, 'updated_at', r.updated_at,
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = r.created_by))
        order by r.spent_on desc, r.created_at desc)
      from (select * from f order by spent_on desc, created_at desc offset v_offset limit v_limit) r), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.finance_expenses(uuid, date, date, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.finance_expenses(uuid, date, date, text, text, integer, integer) to authenticated;

-- One expense, for the edit form.
create or replace function public.finance_expense(p_store uuid, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  select jsonb_build_object('id', x.id, 'title', x.title, 'amount_vnd', x.amount_vnd, 'category', x.category,
    'spent_on', x.spent_on, 'note', x.note, 'receipt_path', x.receipt_path)
    into v_result
  from public.store_expenses x where x.id = p_id and x.store_id = p_store;
  return v_result;
end;
$$;
revoke all on function public.finance_expense(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finance_expense(uuid, uuid) to authenticated;

-- Dishes with their price and cost, and the latest cost changes.
create or replace function public.finance_costs(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  select jsonb_build_object(
    'dishes', coalesce((select jsonb_agg(jsonb_build_object(
        'product_id', p.id, 'name', p.name, 'status', p.status, 'category', c.name,
        'price_vnd', p.price_vnd, 'sale_price_vnd', p.sale_price_vnd,
        'unit_cost_vnd', pc.unit_cost_vnd, 'cost_updated_at', pc.updated_at)
        order by c.sort_order nulls last, c.name nulls last, p.sort_order nulls last, p.name)
      from public.products p
      left join public.categories c on c.id = p.category_id
      left join public.product_costs pc on pc.product_id = p.id
      where p.store_id = p_store and p.status <> 'archived'), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('product_name', h.product_name, 'old_cost_vnd', h.old_cost_vnd,
        'new_cost_vnd', h.new_cost_vnd, 'changed_at', h.changed_at,
        'changed_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = h.changed_by)) order by h.changed_at desc, h.id desc)
      from (select * from public.product_cost_history where store_id = p_store order by changed_at desc, id desc limit 30) h), '[]'::jsonb),
    'uncosted_orders', (select count(*) from (select e.order_id from public.financial_entries e
      where e.store_id = p_store and e.uncosted_qty <> 0 group by e.order_id having sum(e.uncosted_qty) > 0) u)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.finance_costs(uuid) from public, anon, authenticated;
grant execute on function public.finance_costs(uuid) to authenticated;

-- Refunds recorded by the store (latest first).
create or replace function public.finance_refunds(p_store uuid, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'order_code', o.public_code, 'order_total_vnd', o.total_vnd,
      'amount_vnd', a.amount_vnd, 'reason', a.reason, 'created_at', a.created_at,
      'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
        left join public.profiles pr on pr.id = u.id where u.id = a.created_by)) order by a.created_at desc), '[]'::jsonb)
    into v_result
  from (select * from public.order_adjustments where store_id = p_store
    order by created_at desc limit least(greatest(coalesce(p_limit, 30), 1), 200)) a
  join public.orders o on o.id = a.order_id;
  return v_result;
end;
$$;
revoke all on function public.finance_refunds(uuid, integer) from public, anon, authenticated;
grant execute on function public.finance_refunds(uuid, integer) to authenticated;

-- Compares the ledger with the orders created in the range; with p_fix, posts the differences again.
create or replace function public.finance_reconcile(p_store uuid, p_from date, p_to date, p_fix boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz := (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh');
  v_end timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh');
  v_checked integer;
  v_fixed integer := 0;
  r record;
  v_result jsonb;
begin
  perform public.finance_require_access(p_store);
  perform public.finance_check_range(p_from, p_to, 93);
  if p_fix then
    for r in
      select c.id from public.finance_reconcile_rows(p_store, v_start, v_end) c where c.expected_revenue <> c.recorded_revenue
        or c.expected_orders <> c.recorded_orders
    loop
      perform public.finance_post_order(r.id);
      v_fixed := v_fixed + 1;
    end loop;
  end if;
  select count(*) into v_checked from public.orders o where o.store_id = p_store and o.created_at >= v_start and o.created_at < v_end;
  select jsonb_build_object(
    'checked', v_checked,
    'fixed', v_fixed,
    'queued', (select count(*) from public.finance_resync_queue q where q.store_id = p_store),
    'mismatches', coalesce(jsonb_agg(jsonb_build_object('order_code', c.public_code, 'expected', c.expected_revenue,
      'recorded', c.recorded_revenue, 'expected_orders', c.expected_orders, 'recorded_orders', c.recorded_orders)
      order by c.public_code), '[]'::jsonb)
  ) into v_result
  from public.finance_reconcile_rows(p_store, v_start, v_end) c
  where c.expected_revenue <> c.recorded_revenue or c.expected_orders <> c.recorded_orders;
  return v_result;
end;
$$;

-- Expected (from the orders now) and recorded (ledger) revenue of each order created in [p_start, p_end).
create or replace function public.finance_reconcile_rows(p_store uuid, p_start timestamptz, p_end timestamptz)
returns table (id uuid, public_code text, expected_revenue bigint, recorded_revenue bigint, expected_orders integer, recorded_orders integer)
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select o.*, (o.status = 'completed' and o.payment_status = 'paid') as recognised,
      coalesce((select s.amount from public.settlement_sponsored s join public.loyalty_vouchers v on v.code = s.voucher
        where v.code = o.promotion_code and v.shop = o.store_id and v.used_order = o.id and s.amount = o.discount_vnd), 0) as sponsored,
      coalesce((select sum(a.amount_vnd) from public.order_adjustments a where a.order_id = o.id and a.kind = 'refund'), 0) as refunded
    from public.orders o
    where o.store_id = p_store and o.created_at >= p_start and o.created_at < p_end
  )
  select o.id, o.public_code,
    case when o.recognised then (o.subtotal_vnd - greatest(least(coalesce(o.discount_vnd, 0), o.subtotal_vnd) - o.sponsored, 0)
      + coalesce(o.delivery_fee_vnd, 0) - least(o.refunded, greatest(o.total_vnd, 0)))::bigint else 0::bigint end,
    coalesce((select sum(e.gross_vnd - e.discount_vnd - e.refund_vnd + e.delivery_fee_vnd) from public.financial_entries e where e.order_id = o.id), 0)::bigint,
    case when o.recognised then 1 else 0 end,
    coalesce((select sum(e.order_count) from public.financial_entries e where e.order_id = o.id), 0)::integer
  from o;
$$;
revoke all on function public.finance_reconcile_rows(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.finance_reconcile(uuid, date, date, boolean) from public, anon, authenticated;
grant execute on function public.finance_reconcile(uuid, date, date, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Access: no direct table access for the browser; everything goes through the functions above.
-- ---------------------------------------------------------------------------
alter table public.product_costs enable row level security;
alter table public.product_cost_history enable row level security;
alter table public.store_expenses enable row level security;
alter table public.order_adjustments enable row level security;
alter table public.financial_entries enable row level security;
alter table public.finance_resync_queue enable row level security;
revoke all on public.product_costs, public.product_cost_history, public.store_expenses, public.order_adjustments,
  public.financial_entries, public.finance_resync_queue from public, anon, authenticated;

-- Audit (data_change_log, 202612140008): who changed costs, expenses and refunds.
do $$
declare
  spec record;
begin
  for spec in select * from (values
    ('product_costs', 'product_id', 'updated_by'),
    ('store_expenses', 'id', 'updated_by'),
    ('order_adjustments', 'id', 'request_key')
  ) as t(tbl, keys, ignored) loop
    execute format('drop trigger if exists audit_data_change on public.%I', spec.tbl);
    execute format('create trigger audit_data_change after insert or update or delete on public.%I
      for each row execute function public.audit_data_change(%L, %L)', spec.tbl, spec.keys, spec.ignored);
  end loop;
end;
$$;

-- Receipt images: private bucket, "<store id>/<uuid>.<ext>", owner of the store with the finance feature.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-finance-receipts', 'store-finance-receipts', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Whether an expense still points at the file (the browser cannot read store_expenses itself).
create or replace function public.finance_receipt_in_use(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.store_expenses x where x.receipt_path = p_path);
$$;
revoke all on function public.finance_receipt_in_use(text) from public, anon;
grant execute on function public.finance_receipt_in_use(text) to authenticated;

drop policy if exists store_finance_receipts_read on storage.objects;
drop policy if exists store_finance_receipts_insert on storage.objects;
drop policy if exists store_finance_receipts_delete on storage.objects;
create policy store_finance_receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'store-finance-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(name))[1] and public.finance_can_access(s.id)));
create policy store_finance_receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-finance-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(name))[1] and public.finance_can_access(s.id)));
create policy store_finance_receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-finance-receipts' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(name))[1] and public.finance_can_access(s.id))
    and not public.finance_receipt_in_use(name));

-- ---------------------------------------------------------------------------
-- Owner change log (202612140014): finance group.
-- ---------------------------------------------------------------------------
create or replace function public.owner_data_changes(
  p_store uuid, p_group text default null, p_actor uuid default null, p_since timestamptz default null,
  p_offset integer default 0, p_limit integer default 30
)
returns table (
  id bigint, occurred_at timestamptz, table_name text, operation text, subject text,
  actor_id uuid, actor_kind text, actor_name text, actor_avatar text, changes jsonb, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  store_tables constant text[] := array['store_payment_methods', 'products', 'product_options', 'product_option_groups',
    'stores', 'store_members', 'store_staff_invitations', 'store_promotions', 'product_costs', 'store_expenses', 'order_adjustments'];
  tables text[] := case p_group
    when 'bank' then array['store_payment_methods']
    when 'menu' then array['products', 'product_options', 'product_option_groups']
    when 'store' then array['stores']
    when 'staff' then array['store_members', 'store_staff_invitations']
    when 'promotions' then array['store_promotions']
    when 'finance' then array['product_costs', 'store_expenses', 'order_adjustments']
    else store_tables
  end;
  hidden constant text[] := array['id', 'store_id', 'user_id', 'invited_by', 'created_by', 'billing_owner_id', 'granted_by', 'group_id', 'product_id',
    'order_id', 'receipt_path', 'updated_by'];
begin
  if p_store is null or not public.has_store_role(p_store, array['owner']::public.store_member_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return query
    with filtered as (
      select l.id, l.occurred_at, l.table_name, l.operation, l.row_key, l.actor_id, l.changes - hidden as changes
      from public.data_change_log l
      where l.store_id = p_store
        and l.table_name = any (tables)
        and (p_actor is null or l.actor_id = p_actor)
        and (p_since is null or l.occurred_at >= p_since)
    ), visible as (
      select f.* from filtered f where not (f.operation = 'update' and f.changes = '{}'::jsonb)
    ), page as (
      select v.*, count(*) over () as total from visible v
      order by v.occurred_at desc, v.id desc
      offset greatest(coalesce(p_offset, 0), 0)
      limit least(greatest(coalesce(p_limit, 30), 1), 100)
    )
    select p.id, p.occurred_at, p.table_name, p.operation,
      case p.table_name
        when 'products' then coalesce((select x.name from public.products x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'product_options' then coalesce((select x.name from public.product_options x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'product_option_groups' then coalesce((select x.name from public.product_option_groups x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'store_promotions' then coalesce((select x.code from public.store_promotions x where x.id::text = p.row_key),
          p.changes ->> 'code', p.changes -> 'code' ->> 'new')
        when 'store_members' then (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id::text = split_part(p.row_key, '/', 2))
        when 'store_staff_invitations' then coalesce(p.changes ->> 'email', p.changes -> 'email' ->> 'new',
          (select x.email from public.store_staff_invitations x where x.id::text = p.row_key))
        when 'product_costs' then (select x.name from public.products x where x.id::text = p.row_key)
        when 'store_expenses' then coalesce((select x.title from public.store_expenses x where x.id::text = p.row_key),
          p.changes ->> 'title', p.changes -> 'title' ->> 'new')
        when 'order_adjustments' then (select o.public_code from public.order_adjustments a join public.orders o on o.id = a.order_id
          where a.id::text = p.row_key)
      end,
      p.actor_id,
      case
        when p.actor_id is null then 'system'
        when exists (select 1 from public.store_members m where m.store_id = p_store and m.user_id = p.actor_id) then 'member'
        when exists (select 1 from public.platform_admins a where a.user_id = p.actor_id)
          or exists (select 1 from public.platform_staff_roles r where r.user_id = p.actor_id) then 'platform'
        else 'former'
      end,
      -- GrowDesk staff stay anonymous to the store; members and former members show their name.
      case when p.actor_id is null
          or exists (select 1 from public.platform_admins a where a.user_id = p.actor_id)
          or exists (select 1 from public.platform_staff_roles r where r.user_id = p.actor_id) then null
        else (select coalesce(nullif(pr.display_name, ''), u.raw_user_meta_data ->> 'display_name', u.email::text)
          from auth.users u left join public.profiles pr on pr.id = u.id where u.id = p.actor_id)
      end,
      case when exists (select 1 from public.store_members m where m.store_id = p_store and m.user_id = p.actor_id)
        then (select pr.avatar_path from public.profiles pr where pr.id = p.actor_id) end,
      p.changes, p.total
    from page p
    order by p.occurred_at desc, p.id desc;
end;
$$;
revoke all on function public.owner_data_changes(uuid, text, uuid, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.owner_data_changes(uuid, text, uuid, timestamptz, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Backfill: orders already completed and paid, dated when they were completed.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select o.id, coalesce(
      (select max(ev.created_at) from public.store_order_events ev
        where ev.order_id = o.id and ev.event_type = 'status' and ev.new_value = 'completed'),
      o.payment_confirmed_at, o.updated_at) as at
    from public.orders o
    where o.status = 'completed' and o.payment_status = 'paid'
      and not exists (select 1 from public.financial_entries e where e.order_id = o.id)
  loop
    perform public.finance_post_order(r.id, r.at);
  end loop;
end;
$$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'growdesk-finance-resync') then
    perform cron.unschedule('growdesk-finance-resync');
  end if;
  perform cron.schedule('growdesk-finance-resync', '*/10 * * * *', 'select public.finance_resync_pending()');
end;
$$;

commit;
