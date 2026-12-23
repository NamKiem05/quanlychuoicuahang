-- Ingredient inventory, phase 3b: several warehouses and transfers between them.
--
--   * The owner keeps the list of warehouses (at most 5 in use): adds, renames, stops using one. "Kho chính"
--     (the default) always stays; a warehouse can only stop when it holds nothing, has no draft and is not the
--     sales warehouse.
--   * Receipts, issues and stock-takes name their warehouse (the default when none is given, as before).
--   * A transfer moves stock from one warehouse to another in one step, at the moving average cost of the
--     source; refused when the source holds less. The new lot keeps the nearest expiry of what was taken.
--     Both ledger rows (transfer_out, transfer_in) share the transfer line id; the store's total stock and
--     value do not change (except into a negative balance, which takes the price brought in, as a receipt).
--   * The owner picks which warehouse completed orders take stock from (the switch of phase 3a moves there,
--     keeping its start time); "reserved" belongs to that warehouse.
-- Recipe costs keep using the store-wide average (inventory_unit_cost sums every warehouse).
begin;

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
create unique index inventory_warehouses_name_idx on public.inventory_warehouses (store_id, lower(btrim(name)));

alter table public.inventory_transactions drop constraint inventory_transactions_kind_check;
alter table public.inventory_transactions add constraint inventory_transactions_kind_check
  check (kind in ('receipt', 'issue', 'count', 'sale', 'transfer_out', 'transfer_in'));
alter table public.inventory_lots drop constraint inventory_lots_source_kind_check;
alter table public.inventory_lots add constraint inventory_lots_source_kind_check
  check (source_kind in ('receipt', 'count', 'transfer'));
alter table public.inventory_counters drop constraint inventory_counters_kind_check;
alter table public.inventory_counters add constraint inventory_counters_kind_check
  check (kind in ('ingredient', 'receipt', 'issue', 'count', 'transfer'));

create table public.inventory_transfers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text not null,
  from_warehouse_id uuid not null,
  to_warehouse_id uuid not null,
  transferred_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  total_value numeric(18, 4) not null default 0,
  request_key uuid not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, code),
  unique (store_id, request_key),
  foreign key (from_warehouse_id, store_id) references public.inventory_warehouses(id, store_id),
  foreign key (to_warehouse_id, store_id) references public.inventory_warehouses(id, store_id),
  check (from_warehouse_id <> to_warehouse_id)
);
create index inventory_transfers_list_idx on public.inventory_transfers (store_id, transferred_on desc, created_at desc);

create table public.inventory_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  transfer_id uuid not null,
  line_no integer not null check (line_no between 1 and 200),
  ingredient_id uuid not null,
  unit text not null check (unit in ('base', 'purchase')),
  factor numeric(18, 6) not null check (factor > 0),
  quantity numeric(18, 3) not null check (quantity > 0 and quantity <= 1000000000),
  base_quantity numeric(18, 3) not null check (base_quantity > 0),
  unit_cost numeric(18, 4) not null default 0,
  value numeric(18, 4) not null default 0,
  expiry_date date,
  unique (transfer_id, line_no),
  foreign key (transfer_id, store_id) references public.inventory_transfers(id, store_id) on delete cascade,
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id)
);
create index inventory_transfer_lines_ingredient_idx on public.inventory_transfer_lines (ingredient_id);

alter table public.inventory_transfers enable row level security;
alter table public.inventory_transfer_lines enable row level security;
revoke all on table public.inventory_transfers, public.inventory_transfer_lines from public, anon, authenticated;
create trigger inventory_transfer_lines_immutable before update on public.inventory_transfer_lines
  for each row execute function public.inventory_ledger_immutable();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- A warehouse named by a form: one of the store's warehouses in use; the default when none is named.
create or replace function public.inventory_pick_warehouse(p_store uuid, p_value text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if nullif(btrim(coalesce(p_value, '')), '') is null then return public.inventory_default_warehouse(p_store); end if;
  if p_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'unknown warehouse' using errcode = '22023';
  end if;
  select w.id into v_id from public.inventory_warehouses w where w.id = p_value::uuid and w.store_id = p_store and w.active;
  if v_id is null then raise exception 'unknown warehouse' using errcode = '22023'; end if;
  return v_id;
end;
$$;
revoke all on function public.inventory_pick_warehouse(uuid, text) from public, anon, authenticated;

create or replace function public.inventory_next_code(p_store uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_last integer;
begin
  insert into public.inventory_counters as c (store_id, kind, last_value) values (p_store, p_kind, 1)
  on conflict (store_id, kind) do update set last_value = c.last_value + 1
  returning c.last_value into v_last;
  return (case p_kind when 'ingredient' then 'NL' when 'receipt' then 'PN' when 'issue' then 'PX' when 'transfer' then 'DC' else 'KK' end)
    || lpad(v_last::text, 4, '0');
end;
$$;
revoke all on function public.inventory_next_code(uuid, text) from public, anon, authenticated;

/*
 * Posts one stock movement: a ledger row, the new balance and the lots, in the caller's transaction.
 *   p_qty > 0: stock in, worth p_value (receipt line value with its share of shipping, a count gain, or what a
 *              transfer took out of its source); a lot is opened for it. Into a negative balance, the stock left
 *              takes the new unit price.
 *   p_qty < 0: stock out at the moving average cost; refused when the warehouse holds less, except for a
 *              sale, which goes below zero at the current cost (inventory_unit_cost when there is no stock).
 *              Lots are used nearest expiry first. Taking the whole stock takes its whole value.
 * Returns the unit cost used. A line already posted (same kind and line id) changes nothing.
 */
create or replace function public.inventory_post(
  p_store uuid, p_warehouse uuid, p_ingredient uuid, p_kind text, p_source uuid, p_line uuid, p_on date,
  p_qty numeric, p_value numeric, p_expiry date
)
returns numeric language plpgsql security definer set search_path = '' as $$
declare
  v_qty numeric;
  v_value numeric;
  v_cost numeric;
  v_delta numeric;
  v_after numeric;
  v_left numeric;
  v_take numeric;
  v_lot record;
  v_name text;
begin
  if exists (select 1 from public.inventory_transactions t where t.kind = p_kind and t.source_line_id = p_line) then
    select t.unit_cost into v_cost from public.inventory_transactions t where t.kind = p_kind and t.source_line_id = p_line;
    return v_cost;
  end if;
  insert into public.inventory_balances (store_id, warehouse_id, ingredient_id) values (p_store, p_warehouse, p_ingredient)
  on conflict (warehouse_id, ingredient_id) do nothing;
  select b.qty, b.value into v_qty, v_value from public.inventory_balances b
  where b.warehouse_id = p_warehouse and b.ingredient_id = p_ingredient for update;
  v_after := v_qty + p_qty;

  if p_qty > 0 then
    v_cost := round(greatest(coalesce(p_value, 0), 0) / p_qty, 4);
    if v_qty >= 0 then
      v_delta := round(greatest(coalesce(p_value, 0), 0), 4);
    elsif v_after > 0 then
      -- Out of the negative: what is left is worth the new price.
      v_delta := round(v_after * v_cost, 4) - v_value;
    elsif v_after = 0 then
      v_delta := -v_value;
    else
      v_delta := round(p_qty * v_value / v_qty, 4);
    end if;
  else
    if v_qty < -p_qty and p_kind <> 'sale' then
      select i.name into v_name from public.inventory_ingredients i where i.id = p_ingredient;
      raise exception 'insufficient stock: %', v_name using errcode = 'P0004',
        detail = json_build_object('ingredient', p_ingredient, 'available', v_qty, 'requested', -p_qty)::text;
    end if;
    if v_qty > 0 and v_value > 0 then
      v_cost := round(v_value / v_qty, 4);
    elsif v_qty < 0 and v_value < 0 then
      v_cost := round(v_value / v_qty, 4);
    else
      select coalesce(round(u.cost, 4), 0) into v_cost from public.inventory_unit_cost(p_ingredient) u;
      v_cost := coalesce(v_cost, 0);
    end if;
    if v_qty >= -p_qty then
      v_delta := case when -p_qty = v_qty then -v_value else -least(round(-p_qty * v_value / nullif(v_qty, 0), 4), v_value) end;
    else
      -- A sale beyond the stock: the stock there is, then the rest at the current cost.
      v_delta := -(case when v_qty > 0 then v_value else 0 end) - round((-p_qty - greatest(v_qty, 0)) * v_cost, 4);
    end if;
  end if;
  v_delta := coalesce(v_delta, 0);

  insert into public.inventory_transactions (store_id, warehouse_id, ingredient_id, kind, source_id, source_line_id, occurred_on,
    qty_delta, value_delta, unit_cost, qty_after, value_after, created_by)
  values (p_store, p_warehouse, p_ingredient, p_kind, p_source, p_line, p_on,
    p_qty, v_delta, v_cost, v_after, v_value + v_delta, auth.uid());

  update public.inventory_balances b set qty = v_after, value = v_value + v_delta, updated_at = now()
  where b.warehouse_id = p_warehouse and b.ingredient_id = p_ingredient;

  if p_qty > 0 then
    -- Into a negative balance, only what is left over stays in a lot.
    insert into public.inventory_lots (store_id, warehouse_id, ingredient_id, source_kind, source_line_id, received_on, expiry_date,
      qty_received, qty_remaining, unit_cost)
    values (p_store, p_warehouse, p_ingredient,
      case p_kind when 'receipt' then 'receipt' when 'transfer_in' then 'transfer' else 'count' end, p_line, p_on, p_expiry,
      p_qty, least(p_qty, greatest(v_after, 0)), v_cost);
  else
    v_left := -p_qty;
    for v_lot in
      select l.id, l.qty_remaining from public.inventory_lots l
      where l.warehouse_id = p_warehouse and l.ingredient_id = p_ingredient and l.qty_remaining > 0
      order by l.expiry_date nulls last, l.received_on, l.created_at
      for update
    loop
      exit when v_left <= 0;
      v_take := least(v_left, v_lot.qty_remaining);
      update public.inventory_lots l set qty_remaining = l.qty_remaining - v_take where l.id = v_lot.id;
      v_left := v_left - v_take;
    end loop;
  end if;
  return v_cost;
end;
$$;
revoke all on function public.inventory_post(uuid, uuid, uuid, text, uuid, uuid, date, numeric, numeric, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Warehouses: everyone with the stock sees them; the owner manages them.
-- ---------------------------------------------------------------------------
create or replace function public.inventory_warehouses_list(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  return jsonb_build_object('can_manage', v_owner, 'can_see_cost', v_owner, 'limit', 5,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'is_default', w.is_default, 'active', w.active,
        'sales', w.sales_since is not null, 'sales_since', w.sales_since, 'created_at', w.created_at,
        'in_stock', (select count(*) from public.inventory_balances b where b.warehouse_id = w.id and b.qty > 0),
        'negative', (select count(*) from public.inventory_balances b where b.warehouse_id = w.id and b.qty < 0),
        'value', case when v_owner then (select round(coalesce(sum(b.value), 0), 0) from public.inventory_balances b where b.warehouse_id = w.id) end,
        'drafts', (select count(*) from public.inventory_receipts r where r.warehouse_id = w.id and r.status = 'draft')
          + (select count(*) from public.inventory_counts c where c.warehouse_id = w.id and c.status = 'draft'))
      order by w.is_default desc, w.active desc, w.created_at)
      from public.inventory_warehouses w where w.store_id = p_store), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_warehouses_list(uuid) from public, anon;
grant execute on function public.inventory_warehouses_list(uuid) to authenticated;

-- Adds (p_id null) or renames a warehouse. At most 5 in use; names are unique in the store.
create or replace function public.inventory_save_warehouse(p_store uuid, p_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_id uuid;
begin
  perform public.inventory_require_cost(p_store);
  if char_length(v_name) not between 2 and 80 then raise exception 'invalid warehouse name' using errcode = '22023'; end if;
  if p_id is null then
    -- "Kho chính" first, so a store's first added warehouse is never the default by accident.
    perform public.inventory_default_warehouse(p_store);
    perform pg_advisory_xact_lock(hashtextextended(p_store::text, 7195));
    if (select count(*) from public.inventory_warehouses w where w.store_id = p_store and w.active) >= 5 then
      raise exception 'warehouse limit' using errcode = '22023';
    end if;
    insert into public.inventory_warehouses (store_id, name) values (p_store, v_name) returning id into v_id;
  else
    update public.inventory_warehouses w set name = v_name, updated_at = now() where w.id = p_id and w.store_id = p_store
    returning w.id into v_id;
    if v_id is null then raise exception 'warehouse not found' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.inventory_save_warehouse(uuid, uuid, text) from public, anon;
grant execute on function public.inventory_save_warehouse(uuid, uuid, text) to authenticated;

-- Stops or resumes using a warehouse. Stopping needs it empty, without drafts, not the default nor the sales one.
create or replace function public.inventory_set_warehouse_active(p_store uuid, p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_row public.inventory_warehouses;
begin
  perform public.inventory_require_cost(p_store);
  perform pg_advisory_xact_lock(hashtextextended(p_store::text, 7195));
  select * into v_row from public.inventory_warehouses w where w.id = p_id and w.store_id = p_store for update;
  if not found then raise exception 'warehouse not found' using errcode = 'P0002'; end if;
  if v_row.active = p_active then return; end if;
  if not p_active then
    if v_row.is_default then raise exception 'default warehouse stays' using errcode = '22023'; end if;
    if v_row.sales_since is not null then raise exception 'sales warehouse stays' using errcode = '22023'; end if;
    -- Rows locked so nothing posts into it while it stops.
    perform 1 from public.inventory_balances b where b.warehouse_id = p_id for update;
    if exists (select 1 from public.inventory_balances b where b.warehouse_id = p_id and b.qty <> 0) then
      raise exception 'warehouse has stock' using errcode = '22023';
    end if;
    if exists (select 1 from public.inventory_receipts r where r.warehouse_id = p_id and r.status = 'draft')
      or exists (select 1 from public.inventory_counts c where c.warehouse_id = p_id and c.status = 'draft') then
      raise exception 'warehouse has drafts' using errcode = '22023';
    end if;
  elsif (select count(*) from public.inventory_warehouses w where w.store_id = p_store and w.active) >= 5 then
    raise exception 'warehouse limit' using errcode = '22023';
  end if;
  update public.inventory_warehouses w set active = p_active, updated_at = now() where w.id = p_id;
end;
$$;
revoke all on function public.inventory_set_warehouse_active(uuid, uuid, boolean) from public, anon;
grant execute on function public.inventory_set_warehouse_active(uuid, uuid, boolean) to authenticated;

-- The sales switch learns its warehouse: on with a warehouse moves it there (keeping when it started).
drop function public.inventory_set_sales_deduct(uuid, boolean);
create function public.inventory_set_sales_deduct(p_store uuid, p_on boolean, p_warehouse uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_target uuid;
  v_current uuid;
  v_since timestamptz;
begin
  perform public.inventory_require_cost(p_store);
  perform pg_advisory_xact_lock(hashtextextended(p_store::text, 7195));
  if p_on then
    if p_warehouse is not null then v_target := public.inventory_pick_warehouse(p_store, p_warehouse::text); end if;
    select w.id, w.sales_since into v_current, v_since from public.inventory_warehouses w
    where w.store_id = p_store and w.sales_since is not null for update;
    if v_current is null then
      v_current := coalesce(v_target, public.inventory_default_warehouse(p_store));
      update public.inventory_warehouses w set sales_since = now(), updated_at = now() where w.id = v_current
      returning w.sales_since into v_since;
    elsif v_target is not null and v_target <> v_current then
      update public.inventory_warehouses w set sales_since = null, updated_at = now() where w.id = v_current;
      update public.inventory_warehouses w set sales_since = v_since, updated_at = now() where w.id = v_target;
      v_current := v_target;
    end if;
  else
    update public.inventory_warehouses w set sales_since = null, updated_at = now() where w.store_id = p_store and w.sales_since is not null;
  end if;
  return jsonb_build_object('on', p_on, 'since', v_since, 'warehouse', case when p_on then v_current end);
end;
$$;
revoke all on function public.inventory_set_sales_deduct(uuid, boolean, uuid) from public, anon;
grant execute on function public.inventory_set_sales_deduct(uuid, boolean, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Transfers: created and posted at once; every line or none.
-- ---------------------------------------------------------------------------
create or replace function public.inventory_create_transfer(p_store uuid, p_key uuid, p_header jsonb, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_from uuid;
  v_to uuid;
  v_day date;
  v_line record;
  v_cost numeric;
  v_value numeric;
  v_expiry date;
  v_total numeric := 0;
begin
  perform public.inventory_require(p_store);
  if p_key is null then raise exception 'missing request key' using errcode = '22023'; end if;
  select t.id into v_id from public.inventory_transfers t where t.store_id = p_store and t.request_key = p_key;
  if v_id is not null then return v_id; end if;
  if nullif(btrim(coalesce(p_header ->> 'from_warehouse_id', '')), '') is null
    or nullif(btrim(coalesce(p_header ->> 'to_warehouse_id', '')), '') is null then
    raise exception 'unknown warehouse' using errcode = '22023';
  end if;
  v_from := public.inventory_pick_warehouse(p_store, p_header ->> 'from_warehouse_id');
  v_to := public.inventory_pick_warehouse(p_store, p_header ->> 'to_warehouse_id');
  if v_from = v_to then raise exception 'same warehouse' using errcode = '22023'; end if;
  if coalesce(p_header ->> 'transferred_on', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid date' using errcode = '22023'; end if;
  v_day := (p_header ->> 'transferred_on')::date;
  perform public.inventory_check_day(v_day);

  insert into public.inventory_transfers (store_id, code, from_warehouse_id, to_warehouse_id, transferred_on, note, request_key, created_by)
  values (p_store, public.inventory_next_code(p_store, 'transfer'), v_from, v_to, v_day,
    left(btrim(coalesce(p_header ->> 'note', '')), 500), p_key, auth.uid())
  returning id into v_id;

  -- Both balances of every ingredient locked up front, in one order (warehouse, ingredient), so two
  -- transfers in opposite directions cannot wait on each other.
  insert into public.inventory_balances (store_id, warehouse_id, ingredient_id)
  select distinct p_store, w.id, x.ingredient_id from public.inventory_read_lines(p_store, p_lines, false) x
  cross join (values (v_from), (v_to)) w(id)
  on conflict (warehouse_id, ingredient_id) do nothing;
  perform 1 from public.inventory_balances b
  where b.warehouse_id in (v_from, v_to)
    and b.ingredient_id in (select x.ingredient_id from public.inventory_read_lines(p_store, p_lines, false) x)
  order by b.warehouse_id, b.ingredient_id for update;

  for v_line in
    select x.*, gen_random_uuid() as line_id from public.inventory_read_lines(p_store, p_lines, false) x order by x.ingredient_id, x.line_no
  loop
    -- The nearest expiry among the lots this line takes (the source uses nearest expiry first).
    select min(l.expiry_date) into v_expiry from (
      select l.expiry_date, coalesce(sum(l.qty_remaining) over (order by l.expiry_date nulls last, l.received_on, l.created_at, l.id
        rows between unbounded preceding and 1 preceding), 0) as before
      from public.inventory_lots l where l.warehouse_id = v_from and l.ingredient_id = v_line.ingredient_id and l.qty_remaining > 0
    ) l where l.before < v_line.base_quantity;
    v_cost := public.inventory_post(p_store, v_from, v_line.ingredient_id, 'transfer_out', v_id, v_line.line_id, v_day,
      -v_line.base_quantity, null, null);
    select -t.value_delta into v_value from public.inventory_transactions t where t.kind = 'transfer_out' and t.source_line_id = v_line.line_id;
    perform public.inventory_post(p_store, v_to, v_line.ingredient_id, 'transfer_in', v_id, v_line.line_id, v_day,
      v_line.base_quantity, v_value, v_expiry);
    insert into public.inventory_transfer_lines (id, store_id, transfer_id, line_no, ingredient_id, unit, factor, quantity, base_quantity,
      unit_cost, value, expiry_date)
    values (v_line.line_id, p_store, v_id, v_line.line_no, v_line.ingredient_id, v_line.unit, v_line.factor, v_line.quantity,
      v_line.base_quantity, v_cost, v_value, v_expiry);
    v_total := v_total + v_value;
  end loop;
  update public.inventory_transfers t set total_value = v_total where t.id = v_id;
  return v_id;
end;
$$;
revoke all on function public.inventory_create_transfer(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.inventory_create_transfer(uuid, uuid, jsonb, jsonb) to authenticated;

create or replace function public.inventory_transfers_list(p_store uuid, p_from date, p_to date, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  with base as (
    select t.* from public.inventory_transfers t
    where t.store_id = p_store and (p_from is null or t.transferred_on >= p_from) and (p_to is null or t.transferred_on <= p_to)
  )
  select jsonb_build_object('total', (select count(*) from base), 'can_see_cost', v_owner,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'transferred_on', b.transferred_on,
        'from', (select w.name from public.inventory_warehouses w where w.id = b.from_warehouse_id),
        'to', (select w.name from public.inventory_warehouses w where w.id = b.to_warehouse_id),
        'note', b.note, 'created_at', b.created_at, 'value', case when v_owner then round(b.total_value, 0) end,
        'lines', (select count(*) from public.inventory_transfer_lines l where l.transfer_id = b.id),
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = b.created_by)) order by b.transferred_on desc, b.created_at desc)
      from (select * from base order by transferred_on desc, created_at desc
        limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) b), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_transfers_list(uuid, date, date, integer, integer) from public, anon;
grant execute on function public.inventory_transfers_list(uuid, date, date, integer, integer) to authenticated;

create or replace function public.inventory_transfer(p_store uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_row public.inventory_transfers;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  select * into v_row from public.inventory_transfers t where t.id = p_id and t.store_id = p_store;
  if not found then raise exception 'transfer not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'transferred_on', v_row.transferred_on, 'note', v_row.note,
    'from', (select w.name from public.inventory_warehouses w where w.id = v_row.from_warehouse_id),
    'to', (select w.name from public.inventory_warehouses w where w.id = v_row.to_warehouse_id),
    'created_at', v_row.created_at, 'can_see_cost', v_owner, 'value', case when v_owner then round(v_row.total_value, 0) end,
    'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u left join public.profiles pr on pr.id = u.id where u.id = v_row.created_by),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'ingredient', i.name, 'code', i.code,
        'unit_label', case when l.unit = 'purchase' then i.purchase_unit else i.base_unit end, 'base_unit', i.base_unit,
        'quantity', l.quantity, 'base_quantity', l.base_quantity, 'expiry_date', l.expiry_date,
        'unit_cost', case when v_owner then l.unit_cost end, 'value', case when v_owner then round(l.value, 0) end) order by l.line_no)
      from public.inventory_transfer_lines l join public.inventory_ingredients i on i.id = l.ingredient_id where l.transfer_id = p_id), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_transfer(uuid, uuid) from public, anon;
grant execute on function public.inventory_transfer(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Documents name their warehouse
-- ---------------------------------------------------------------------------
create or replace function public.inventory_save_receipt(p_store uuid, p_id uuid, p_key uuid, p_header jsonb, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_status text;
  v_supplier uuid;
  v_day date;
  v_fee bigint := 0;
  v_warehouse uuid;
begin
  perform public.inventory_require(p_store);
  if coalesce(p_header ->> 'supplier_id', '') ~* '^[0-9a-f-]{36}$' then
    v_supplier := (p_header ->> 'supplier_id')::uuid;
    if not exists (select 1 from public.inventory_suppliers s where s.id = v_supplier and s.store_id = p_store) then
      raise exception 'unknown supplier' using errcode = '22023';
    end if;
  end if;
  if coalesce(p_header ->> 'received_on', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid date' using errcode = '22023'; end if;
  v_day := (p_header ->> 'received_on')::date;
  perform public.inventory_check_day(v_day);
  if coalesce(p_header ->> 'shipping_fee', '') ~ '^[0-9]{1,10}$' then v_fee := (p_header ->> 'shipping_fee')::bigint; end if;

  if p_id is null then
    if p_key is null then raise exception 'missing request key' using errcode = '22023'; end if;
    select r.id into v_id from public.inventory_receipts r where r.store_id = p_store and r.request_key = p_key;
    if v_id is not null then return v_id; end if;
    v_warehouse := public.inventory_pick_warehouse(p_store, p_header ->> 'warehouse_id');
    insert into public.inventory_receipts (store_id, warehouse_id, code, supplier_id, received_on, shipping_fee_vnd, note, request_key, created_by, updated_by)
    values (p_store, v_warehouse, public.inventory_next_code(p_store, 'receipt'), v_supplier, v_day, v_fee,
      btrim(coalesce(p_header ->> 'note', '')), p_key, auth.uid(), auth.uid())
    returning id into v_id;
  else
    select r.id, r.status, r.warehouse_id into v_id, v_status, v_warehouse from public.inventory_receipts r
    where r.id = p_id and r.store_id = p_store for update;
    if v_id is null then raise exception 'receipt not found' using errcode = 'P0002'; end if;
    if v_status <> 'draft' then raise exception 'receipt is closed' using errcode = '55000'; end if;
    -- A draft keeps its warehouse unless the form names another one in use.
    if nullif(btrim(coalesce(p_header ->> 'warehouse_id', '')), '') is not null then
      v_warehouse := public.inventory_pick_warehouse(p_store, p_header ->> 'warehouse_id');
    end if;
    update public.inventory_receipts r set supplier_id = v_supplier, received_on = v_day, shipping_fee_vnd = v_fee, warehouse_id = v_warehouse,
      note = btrim(coalesce(p_header ->> 'note', '')), updated_by = auth.uid()
    where r.id = v_id;
    delete from public.inventory_receipt_lines l where l.receipt_id = v_id;
  end if;

  insert into public.inventory_receipt_lines (store_id, receipt_id, line_no, ingredient_id, unit, factor, quantity, base_quantity,
    unit_price_vnd, amount_vnd, expiry_date)
  select p_store, v_id, x.line_no, x.ingredient_id, x.unit, x.factor, x.quantity, x.base_quantity, x.unit_price,
    round(x.quantity * x.unit_price, 2), x.expiry_date
  from public.inventory_read_lines(p_store, p_lines, true) x;
  return v_id;
end;
$$;
revoke all on function public.inventory_save_receipt(uuid, uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.inventory_save_receipt(uuid, uuid, uuid, jsonb, jsonb) to authenticated;

create or replace function public.inventory_receipts_list(p_store uuid, p_status text, p_from date, p_to date, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  with base as (
    select r.*, s.name as supplier_name,
      (select count(*) from public.inventory_receipt_lines l where l.receipt_id = r.id) as lines,
      (select coalesce(sum(l.amount_vnd), 0) from public.inventory_receipt_lines l where l.receipt_id = r.id) + r.shipping_fee_vnd as amount
    from public.inventory_receipts r left join public.inventory_suppliers s on s.id = r.supplier_id
    where r.store_id = p_store and (nullif(p_status, '') is null or r.status = p_status)
      and (p_from is null or r.received_on >= p_from) and (p_to is null or r.received_on <= p_to)
  )
  select jsonb_build_object('total', (select count(*) from base),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'status', b.status, 'received_on', b.received_on,
        'supplier', b.supplier_name, 'lines', b.lines, 'amount', b.amount, 'created_at', b.created_at,
        'warehouse', (select w.name from public.inventory_warehouses w where w.id = b.warehouse_id),
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = b.created_by)) order by b.received_on desc, b.created_at desc)
      from (select * from base order by received_on desc, created_at desc
        limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) b), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_receipts_list(uuid, text, date, date, integer, integer) from public, anon;
grant execute on function public.inventory_receipts_list(uuid, text, date, date, integer, integer) to authenticated;

create or replace function public.inventory_receipt(p_store uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_row public.inventory_receipts;
begin
  perform public.inventory_require(p_store);
  select * into v_row from public.inventory_receipts r where r.id = p_id and r.store_id = p_store;
  if not found then raise exception 'receipt not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'status', v_row.status, 'received_on', v_row.received_on,
    'supplier_id', v_row.supplier_id, 'supplier', (select s.name from public.inventory_suppliers s where s.id = v_row.supplier_id),
    'warehouse_id', v_row.warehouse_id, 'warehouse', (select w.name from public.inventory_warehouses w where w.id = v_row.warehouse_id),
    'shipping_fee', v_row.shipping_fee_vnd, 'note', v_row.note, 'total', v_row.total_vnd,
    'created_at', v_row.created_at, 'confirmed_at', v_row.confirmed_at,
    'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u left join public.profiles pr on pr.id = u.id where u.id = v_row.created_by),
    'confirmed_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u left join public.profiles pr on pr.id = u.id where u.id = v_row.confirmed_by),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'ingredient_id', l.ingredient_id, 'ingredient', i.name, 'code', i.code,
        'unit', l.unit, 'unit_label', case when l.unit = 'purchase' then i.purchase_unit else i.base_unit end, 'base_unit', i.base_unit,
        'factor', l.factor, 'quantity', l.quantity, 'base_quantity', l.base_quantity, 'unit_price', l.unit_price_vnd,
        'amount', l.amount_vnd, 'shipping', l.shipping_vnd, 'expiry_date', l.expiry_date) order by l.line_no)
      from public.inventory_receipt_lines l join public.inventory_ingredients i on i.id = l.ingredient_id where l.receipt_id = p_id), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_receipt(uuid, uuid) from public, anon;
grant execute on function public.inventory_receipt(uuid, uuid) to authenticated;

create or replace function public.inventory_create_issue(p_store uuid, p_key uuid, p_header jsonb, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_kind text := coalesce(p_header ->> 'kind', '');
  v_day date;
  v_warehouse uuid;
  v_line record;
  v_cost numeric;
  v_total numeric := 0;
begin
  perform public.inventory_require(p_store);
  if p_key is null then raise exception 'missing request key' using errcode = '22023'; end if;
  select s.id into v_id from public.inventory_issues s where s.store_id = p_store and s.request_key = p_key;
  if v_id is not null then return v_id; end if;
  if v_kind not in ('internal_use', 'disposal', 'spoiled', 'production') then raise exception 'invalid kind' using errcode = '22023'; end if;
  if coalesce(p_header ->> 'issued_on', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid date' using errcode = '22023'; end if;
  v_day := (p_header ->> 'issued_on')::date;
  perform public.inventory_check_day(v_day);
  v_warehouse := public.inventory_pick_warehouse(p_store, p_header ->> 'warehouse_id');
  insert into public.inventory_issues (store_id, warehouse_id, code, kind, reason, issued_on, request_key, created_by)
  values (p_store, v_warehouse, public.inventory_next_code(p_store, 'issue'), v_kind, btrim(coalesce(p_header ->> 'reason', '')), v_day, p_key, auth.uid())
  returning id into v_id;
  -- Lines in ingredient order so two issues at once lock balances in the same order.
  for v_line in
    select x.*, gen_random_uuid() as line_id from public.inventory_read_lines(p_store, p_lines, false) x order by x.ingredient_id, x.line_no
  loop
    v_cost := public.inventory_post(p_store, v_warehouse, v_line.ingredient_id, 'issue', v_id, v_line.line_id, v_day, -v_line.base_quantity, null, null);
    insert into public.inventory_issue_lines (id, store_id, issue_id, line_no, ingredient_id, unit, factor, quantity, base_quantity, unit_cost, value)
    select v_line.line_id, p_store, v_id, v_line.line_no, v_line.ingredient_id, v_line.unit, v_line.factor, v_line.quantity, v_line.base_quantity,
      v_cost, -t.value_delta
    from public.inventory_transactions t where t.kind = 'issue' and t.source_line_id = v_line.line_id;
    v_total := v_total + (select -t.value_delta from public.inventory_transactions t where t.kind = 'issue' and t.source_line_id = v_line.line_id);
  end loop;
  update public.inventory_issues s set total_value = v_total where s.id = v_id;
  return v_id;
end;
$$;
revoke all on function public.inventory_create_issue(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.inventory_create_issue(uuid, uuid, jsonb, jsonb) to authenticated;

create or replace function public.inventory_issues_list(p_store uuid, p_kind text, p_from date, p_to date, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  with base as (
    select s.* from public.inventory_issues s
    where s.store_id = p_store and (nullif(p_kind, '') is null or s.kind = p_kind)
      and (p_from is null or s.issued_on >= p_from) and (p_to is null or s.issued_on <= p_to)
  )
  select jsonb_build_object('total', (select count(*) from base), 'can_see_cost', v_owner,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'kind', b.kind, 'reason', b.reason,
        'issued_on', b.issued_on, 'created_at', b.created_at, 'value', case when v_owner then round(b.total_value, 0) end,
        'warehouse', (select w.name from public.inventory_warehouses w where w.id = b.warehouse_id),
        'lines', (select count(*) from public.inventory_issue_lines l where l.issue_id = b.id),
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = b.created_by)) order by b.issued_on desc, b.created_at desc)
      from (select * from base order by issued_on desc, created_at desc
        limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) b), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_issues_list(uuid, text, date, date, integer, integer) from public, anon;
grant execute on function public.inventory_issues_list(uuid, text, date, date, integer, integer) to authenticated;

create or replace function public.inventory_issue(p_store uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_row public.inventory_issues;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  select * into v_row from public.inventory_issues s where s.id = p_id and s.store_id = p_store;
  if not found then raise exception 'issue not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'kind', v_row.kind, 'reason', v_row.reason, 'issued_on', v_row.issued_on,
    'created_at', v_row.created_at, 'can_see_cost', v_owner, 'value', case when v_owner then round(v_row.total_value, 0) end,
    'warehouse', (select w.name from public.inventory_warehouses w where w.id = v_row.warehouse_id),
    'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u left join public.profiles pr on pr.id = u.id where u.id = v_row.created_by),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('ingredient', i.name, 'code', i.code,
        'unit_label', case when l.unit = 'purchase' then i.purchase_unit else i.base_unit end, 'base_unit', i.base_unit,
        'quantity', l.quantity, 'base_quantity', l.base_quantity,
        'unit_cost', case when v_owner then l.unit_cost end, 'value', case when v_owner then round(l.value, 0) end) order by l.line_no)
      from public.inventory_issue_lines l join public.inventory_ingredients i on i.id = l.ingredient_id where l.issue_id = p_id), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_issue(uuid, uuid) from public, anon;
grant execute on function public.inventory_issue(uuid, uuid) to authenticated;

-- A stock-take names its warehouse (the default when none).
drop function public.inventory_start_count(uuid, uuid, text, text);
create function public.inventory_start_count(p_store uuid, p_key uuid, p_category text, p_note text, p_warehouse uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_category text := nullif(btrim(coalesce(p_category, '')), '');
begin
  perform public.inventory_require(p_store);
  if p_key is null then raise exception 'missing request key' using errcode = '22023'; end if;
  select c.id into v_id from public.inventory_counts c where c.store_id = p_store and c.request_key = p_key;
  if v_id is not null then return v_id; end if;
  if not exists (select 1 from public.inventory_ingredients i where i.store_id = p_store and i.active
      and (v_category is null or i.category = v_category)) then
    raise exception 'nothing to count' using errcode = '22023';
  end if;
  insert into public.inventory_counts (store_id, warehouse_id, code, counted_on, category, note, request_key, created_by)
  values (p_store, public.inventory_pick_warehouse(p_store, p_warehouse::text), public.inventory_next_code(p_store, 'count'),
    public.finance_business_date(now()), v_category, btrim(coalesce(p_note, '')), p_key, auth.uid())
  returning id into v_id;
  insert into public.inventory_count_lines (store_id, count_id, ingredient_id)
  select p_store, v_id, i.id from public.inventory_ingredients i
  where i.store_id = p_store and i.active and (v_category is null or i.category = v_category);
  return v_id;
end;
$$;
revoke all on function public.inventory_start_count(uuid, uuid, text, text, uuid) from public, anon;
grant execute on function public.inventory_start_count(uuid, uuid, text, text, uuid) to authenticated;

create or replace function public.inventory_counts_list(p_store uuid, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  select jsonb_build_object('total', (select count(*) from public.inventory_counts c where c.store_id = p_store), 'can_see_cost', v_owner,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'status', c.status, 'counted_on', c.counted_on,
        'category', c.category, 'note', c.note, 'created_at', c.created_at,
        'warehouse', (select w.name from public.inventory_warehouses w where w.id = c.warehouse_id),
        'lines', (select count(*) from public.inventory_count_lines l where l.count_id = c.id),
        'counted', (select count(*) from public.inventory_count_lines l where l.count_id = c.id and l.counted_qty is not null),
        'differences', (select count(*) from public.inventory_count_lines l where l.count_id = c.id and l.diff_qty <> 0),
        'diff_value', case when v_owner then (select round(coalesce(sum(l.diff_value), 0), 0) from public.inventory_count_lines l where l.count_id = c.id) end,
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = c.created_by)) order by c.created_at desc)
      from (select * from public.inventory_counts c where c.store_id = p_store order by c.created_at desc
        limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) c), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_counts_list(uuid, integer, integer) from public, anon;
grant execute on function public.inventory_counts_list(uuid, integer, integer) to authenticated;

create or replace function public.inventory_count(p_store uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_row public.inventory_counts;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  select * into v_row from public.inventory_counts c where c.id = p_id and c.store_id = p_store;
  if not found then raise exception 'count not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'status', v_row.status, 'counted_on', v_row.counted_on,
    'category', v_row.category, 'note', v_row.note, 'created_at', v_row.created_at, 'confirmed_at', v_row.confirmed_at,
    'can_see_cost', v_owner, 'warehouse', (select w.name from public.inventory_warehouses w where w.id = v_row.warehouse_id),
    'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u left join public.profiles pr on pr.id = u.id where u.id = v_row.created_by),
    'confirmed_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u left join public.profiles pr on pr.id = u.id where u.id = v_row.confirmed_by),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'ingredient', i.name, 'code', i.code,
        'category', i.category, 'base_unit', i.base_unit, 'counted_qty', l.counted_qty,
        'system_qty', coalesce(l.system_qty, (select coalesce(sum(b.qty), 0) from public.inventory_balances b
          where b.ingredient_id = l.ingredient_id and b.warehouse_id = v_row.warehouse_id)),
        'diff_qty', l.diff_qty, 'diff_value', case when v_owner then round(l.diff_value, 0) end) order by i.category, i.name)
      from public.inventory_count_lines l join public.inventory_ingredients i on i.id = l.ingredient_id where l.count_id = p_id), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_count(uuid, uuid) from public, anon;
grant execute on function public.inventory_count(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Stock by warehouse
-- ---------------------------------------------------------------------------
-- Line pickers: the store total as before, plus the stock of each warehouse that holds some.
create or replace function public.inventory_ingredient_options(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'name', i.name, 'category', i.category,
      'base_unit', i.base_unit, 'purchase_unit', i.purchase_unit, 'purchase_factor', i.purchase_factor,
      'qty', coalesce((select sum(b.qty) from public.inventory_balances b where b.ingredient_id = i.id), 0),
      'stock', coalesce((select jsonb_object_agg(b.warehouse_id, b.qty) from public.inventory_balances b
        where b.ingredient_id = i.id and b.qty <> 0), '{}'::jsonb),
      'reference_price', case when v_owner then i.reference_price_vnd end) order by i.category, i.name)
    from public.inventory_ingredients i where i.store_id = p_store and i.active), '[]'::jsonb);
end;
$$;
revoke all on function public.inventory_ingredient_options(uuid) from public, anon;
grant execute on function public.inventory_ingredient_options(uuid) to authenticated;

-- Ingredient list of the whole store, or of one warehouse (p_warehouse). Reserved stock belongs to the sales warehouse.
drop function public.inventory_ingredients_list(uuid, text, text, text, integer, integer);
create function public.inventory_ingredients_list(
  p_store uuid, p_search text, p_category text, p_filter text, p_limit integer, p_offset integer, p_warehouse uuid default null
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_sales uuid;
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  if p_warehouse is not null and not exists (select 1 from public.inventory_warehouses w where w.id = p_warehouse and w.store_id = p_store) then
    raise exception 'warehouse not found' using errcode = 'P0002';
  end if;
  select w.id into v_sales from public.inventory_warehouses w where w.store_id = p_store and w.sales_since is not null;
  with stock as (
    select b.ingredient_id, sum(b.qty) as qty, sum(b.value) as value
    from public.inventory_balances b where b.store_id = p_store and (p_warehouse is null or b.warehouse_id = p_warehouse)
    group by b.ingredient_id
  ), reserved as (
    select r.ingredient_id, r.qty from public.inventory_reserved(p_store) r where p_warehouse is null or p_warehouse = v_sales
  ), base as (
    select i.*, coalesce(s.qty, 0) as qty, coalesce(s.value, 0) as value, coalesce(rv.qty, 0) as reserved
    from public.inventory_ingredients i left join stock s on s.ingredient_id = i.id left join reserved rv on rv.ingredient_id = i.id
    where i.store_id = p_store
      and (v_search is null or i.name ilike '%' || v_search || '%' or i.code ilike '%' || v_search || '%')
      and (nullif(p_category, '') is null or i.category = p_category)
      and case coalesce(p_filter, 'active')
        when 'all' then true
        when 'inactive' then not i.active
        when 'low' then i.active and i.min_stock > 0 and coalesce(s.qty, 0) > 0 and coalesce(s.qty, 0) <= i.min_stock
        when 'out' then i.active and coalesce(s.qty, 0) <= 0
        else i.active
      end
  ), page as (
    select * from base order by category, name
    limit least(greatest(coalesce(p_limit, 50), 1), 3000) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'categories', coalesce((select jsonb_agg(c order by c) from (select distinct i.category as c from public.inventory_ingredients i
      where i.store_id = p_store and i.category <> '') x), '[]'::jsonb),
    'counts', (select jsonb_build_object(
        'active', count(*) filter (where i.active),
        'inactive', count(*) filter (where not i.active),
        'low', count(*) filter (where i.active and i.min_stock > 0 and coalesce(s.qty, 0) > 0 and coalesce(s.qty, 0) <= i.min_stock),
        'out', count(*) filter (where i.active and coalesce(s.qty, 0) <= 0))
      from public.inventory_ingredients i left join stock s on s.ingredient_id = i.id where i.store_id = p_store),
    'can_see_cost', v_owner,
    'sales_on', v_sales is not null,
    'warehouse', p_warehouse,
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'code', p.code, 'name', p.name, 'category', p.category, 'image_path', p.image_path,
        'base_unit', p.base_unit, 'purchase_unit', p.purchase_unit, 'purchase_factor', p.purchase_factor,
        'min_stock', p.min_stock, 'active', p.active, 'qty', p.qty, 'reserved', p.reserved,
        'reference_price', case when v_owner then p.reference_price_vnd end,
        'average_cost', case when v_owner and p.qty > 0 then round(p.value / p.qty, 4) end,
        'value', case when v_owner then round(p.value, 0) end
      ) order by p.category, p.name) from page p), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_ingredients_list(uuid, text, text, text, integer, integer, uuid) from public, anon;
grant execute on function public.inventory_ingredients_list(uuid, text, text, text, integer, integer, uuid) to authenticated;

-- One ingredient: as before, plus its stock in each warehouse and the warehouse of each lot and movement.
create or replace function public.inventory_ingredient(p_store uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_row public.inventory_ingredients;
  v_qty numeric;
  v_value numeric;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  select * into v_row from public.inventory_ingredients i where i.id = p_id and i.store_id = p_store;
  if not found then raise exception 'ingredient not found' using errcode = 'P0002'; end if;
  select coalesce(sum(b.qty), 0), coalesce(sum(b.value), 0) into v_qty, v_value from public.inventory_balances b where b.ingredient_id = p_id;
  return jsonb_build_object(
    'id', v_row.id, 'code', v_row.code, 'name', v_row.name, 'category', v_row.category, 'image_path', v_row.image_path,
    'base_unit', v_row.base_unit, 'purchase_unit', v_row.purchase_unit, 'purchase_factor', v_row.purchase_factor,
    'min_stock', v_row.min_stock, 'active', v_row.active, 'note', v_row.note, 'qty', v_qty,
    'can_see_cost', v_owner,
    'locked_unit', exists (select 1 from public.inventory_transactions t where t.ingredient_id = p_id)
      or exists (select 1 from public.inventory_receipt_lines l where l.ingredient_id = p_id),
    'reference_price', case when v_owner then v_row.reference_price_vnd end,
    'average_cost', case when v_owner and v_qty > 0 then round(v_value / v_qty, 4) end,
    'value', case when v_owner then round(v_value, 0) end,
    'warehouses', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'qty', coalesce(b.qty, 0),
        'value', case when v_owner then round(coalesce(b.value, 0), 0) end,
        'average_cost', case when v_owner and b.qty > 0 then round(b.value / b.qty, 4) end) order by w.is_default desc, w.created_at)
      from public.inventory_warehouses w left join public.inventory_balances b on b.warehouse_id = w.id and b.ingredient_id = p_id
      where w.store_id = p_store and (w.active or coalesce(b.qty, 0) <> 0)), '[]'::jsonb),
    'lots', coalesce((select jsonb_agg(jsonb_build_object('received_on', l.received_on, 'expiry_date', l.expiry_date,
        'qty_received', l.qty_received, 'qty_remaining', l.qty_remaining, 'source', l.source_kind,
        'warehouse', (select w.name from public.inventory_warehouses w where w.id = l.warehouse_id),
        'unit_cost', case when v_owner then l.unit_cost end) order by l.expiry_date nulls last, l.received_on)
      from public.inventory_lots l where l.ingredient_id = p_id and l.qty_remaining > 0), '[]'::jsonb),
    'movements', coalesce((select jsonb_agg(m order by m.id desc) from (
        select t.id, t.kind, t.occurred_on, t.created_at, t.qty_delta, t.qty_after,
          case when v_owner then t.unit_cost end as unit_cost, case when v_owner then t.value_delta end as value_delta,
          coalesce(r.code, s.code, c.code, tr.code, o.public_code) as document,
          (select w.name from public.inventory_warehouses w where w.id = t.warehouse_id) as warehouse
        from public.inventory_transactions t
        left join public.inventory_receipts r on t.kind = 'receipt' and r.id = t.source_id
        left join public.inventory_issues s on t.kind = 'issue' and s.id = t.source_id
        left join public.inventory_counts c on t.kind = 'count' and c.id = t.source_id
        left join public.inventory_transfers tr on t.kind in ('transfer_out', 'transfer_in') and tr.id = t.source_id
        left join public.inventory_sales sa on t.kind = 'sale' and sa.id = t.source_id
        left join public.orders o on o.id = sa.order_id
        where t.ingredient_id = p_id order by t.id desc limit 30) m), '[]'::jsonb),
    'prices', case when v_owner then coalesce((select jsonb_agg(jsonb_build_object('old', h.old_price_vnd, 'new', h.new_price_vnd,
        'source', h.source, 'at', h.changed_at, 'by', (select coalesce(nullif(pr.display_name, ''), u.email::text)
          from auth.users u left join public.profiles pr on pr.id = u.id where u.id = h.changed_by)) order by h.changed_at desc)
      from (select * from public.inventory_price_history h where h.ingredient_id = p_id order by h.changed_at desc limit 20) h), '[]'::jsonb) end
  );
end;
$$;
revoke all on function public.inventory_ingredient(uuid, uuid) from public, anon;
grant execute on function public.inventory_ingredient(uuid, uuid) to authenticated;

-- Overview: as before, plus each warehouse in use with its stock, and transfers in the recent rows.
create or replace function public.inventory_overview(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_today date := public.finance_business_date(now());
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  with stock as (
    select i.id, i.code, i.name, i.base_unit, i.min_stock, coalesce(sum(b.qty), 0) as qty, coalesce(sum(b.value), 0) as value
    from public.inventory_ingredients i left join public.inventory_balances b on b.ingredient_id = i.id
    where i.store_id = p_store and i.active group by i.id
  ), lots as (
    select l.*, i.name, i.base_unit from public.inventory_lots l join public.inventory_ingredients i on i.id = l.ingredient_id
    where l.store_id = p_store and l.qty_remaining > 0 and l.expiry_date is not null and l.expiry_date <= v_today + 3 and i.active
  )
  select jsonb_build_object(
    'can_see_cost', v_owner,
    'ingredients', (select count(*) from stock),
    'low', (select count(*) from stock where min_stock > 0 and qty > 0 and qty <= min_stock),
    'out', (select count(*) from stock where qty <= 0),
    'negative', (select count(*) from stock where qty < 0),
    'expiring', (select count(*) from lots where expiry_date >= v_today),
    'expired', (select count(*) from lots where expiry_date < v_today),
    'value', case when v_owner then (select round(coalesce(sum(value), 0), 0) from stock) end,
    'drafts', (select count(*) from public.inventory_receipts r where r.store_id = p_store and r.status = 'draft')
      + (select count(*) from public.inventory_counts c where c.store_id = p_store and c.status = 'draft'),
    'warehouses', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'is_default', w.is_default,
        'sales', w.sales_since is not null,
        'in_stock', (select count(*) from public.inventory_balances b where b.warehouse_id = w.id and b.qty > 0),
        'negative', (select count(*) from public.inventory_balances b where b.warehouse_id = w.id and b.qty < 0),
        'value', case when v_owner then (select round(coalesce(sum(b.value), 0), 0) from public.inventory_balances b where b.warehouse_id = w.id) end)
      order by w.is_default desc, w.created_at)
      from public.inventory_warehouses w where w.store_id = p_store and w.active), '[]'::jsonb),
    'sales', (select jsonb_build_object('since', w.sales_since, 'warehouse_id', w.id, 'warehouse', w.name,
        'failed', (select count(*) from public.inventory_sales s where s.store_id = p_store and s.status = 'failed'),
        'today', (select count(*) from public.inventory_sales s where s.store_id = p_store and s.status = 'posted' and s.occurred_on = v_today),
        'unrecipe', (select coalesce(sum(s.unrecipe_items), 0) from public.inventory_sales s
          where s.store_id = p_store and s.status = 'posted' and s.occurred_on > v_today - 7))
      from (select (select x.sales_since from public.inventory_warehouses x where x.store_id = p_store and x.sales_since is not null) as sales_since,
          (select x.id from public.inventory_warehouses x where x.store_id = p_store and x.sales_since is not null) as id,
          (select x.name from public.inventory_warehouses x where x.store_id = p_store and x.sales_since is not null) as name) w),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'base_unit', s.base_unit,
        'qty', s.qty, 'min_stock', s.min_stock) order by (s.qty > 0), s.qty / nullif(s.min_stock, 0) nulls first, s.name)
      from (select * from stock where qty <= 0 or (min_stock > 0 and qty <= min_stock)
        order by (qty > 0), qty / nullif(min_stock, 0) nulls first, name limit 12) s), '[]'::jsonb),
    'lots', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'name', l.name, 'base_unit', l.base_unit,
        'expiry_date', l.expiry_date, 'qty', l.qty_remaining) order by l.expiry_date, l.name)
      from (select * from lots order by expiry_date, name limit 12) l), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(m order by m.id desc) from (
        select t.id, t.kind, t.occurred_on, t.created_at, t.qty_delta, i.name, i.base_unit,
          case when v_owner then round(t.value_delta, 0) end as value_delta,
          coalesce(r.code, s.code, c.code, tr.code, o.public_code) as document,
          (select w.name from public.inventory_warehouses w where w.id = t.warehouse_id) as warehouse
        from public.inventory_transactions t join public.inventory_ingredients i on i.id = t.ingredient_id
        left join public.inventory_receipts r on t.kind = 'receipt' and r.id = t.source_id
        left join public.inventory_issues s on t.kind = 'issue' and s.id = t.source_id
        left join public.inventory_counts c on t.kind = 'count' and c.id = t.source_id
        left join public.inventory_transfers tr on t.kind in ('transfer_out', 'transfer_in') and tr.id = t.source_id
        left join public.inventory_sales sa on t.kind = 'sale' and sa.id = t.source_id
        left join public.orders o on o.id = sa.order_id
        where t.store_id = p_store order by t.id desc limit 10) m), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_overview(uuid) from public, anon;
grant execute on function public.inventory_overview(uuid) to authenticated;

-- Ledger list: filter by warehouse; "transfer" means both sides; each row names its warehouse
-- and, for a transfer, the other one.
drop function public.inventory_transactions_list(uuid, date, date, uuid, text, integer, integer);
create function public.inventory_transactions_list(
  p_store uuid, p_from date, p_to date, p_ingredient uuid, p_kind text, p_limit integer, p_offset integer, p_warehouse uuid default null
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  perform public.finance_check_range(p_from, p_to, 366);
  v_owner := public.inventory_can_see_cost(p_store);
  with base as (
    select t.* from public.inventory_transactions t
    where t.store_id = p_store and t.occurred_on between p_from and p_to
      and (p_ingredient is null or t.ingredient_id = p_ingredient)
      and (p_warehouse is null or t.warehouse_id = p_warehouse)
      and case when nullif(p_kind, '') is null then true
        when p_kind = 'transfer' then t.kind in ('transfer_out', 'transfer_in')
        else t.kind = p_kind end
  )
  select jsonb_build_object('total', (select count(*) from base), 'can_see_cost', v_owner,
    'value_in', case when v_owner then (select round(coalesce(sum(value_delta) filter (where value_delta > 0), 0), 0) from base) end,
    'value_out', case when v_owner then (select round(coalesce(-sum(value_delta) filter (where value_delta < 0), 0), 0) from base) end,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'occurred_on', b.occurred_on, 'created_at', b.created_at,
        'ingredient_id', b.ingredient_id, 'ingredient', i.name, 'code', i.code, 'base_unit', i.base_unit,
        'qty_delta', b.qty_delta, 'qty_after', b.qty_after,
        'unit_cost', case when v_owner then b.unit_cost end, 'value_delta', case when v_owner then round(b.value_delta, 0) end,
        'document_id', b.source_id, 'document', coalesce(r.code, s.code, c.code, tr.code, o.public_code),
        'detail', case b.kind when 'issue' then s.kind else null end,
        'warehouse', (select w.name from public.inventory_warehouses w where w.id = b.warehouse_id),
        'counterpart', case b.kind
          when 'transfer_out' then (select w.name from public.inventory_warehouses w where w.id = tr.to_warehouse_id)
          when 'transfer_in' then (select w.name from public.inventory_warehouses w where w.id = tr.from_warehouse_id) end,
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = b.created_by)) order by b.occurred_on desc, b.id desc)
      from (select * from base order by occurred_on desc, id desc
        limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b
      join public.inventory_ingredients i on i.id = b.ingredient_id
      left join public.inventory_receipts r on b.kind = 'receipt' and r.id = b.source_id
      left join public.inventory_issues s on b.kind = 'issue' and s.id = b.source_id
      left join public.inventory_counts c on b.kind = 'count' and c.id = b.source_id
      left join public.inventory_transfers tr on b.kind in ('transfer_out', 'transfer_in') and tr.id = b.source_id
      left join public.inventory_sales sa on b.kind = 'sale' and sa.id = b.source_id
      left join public.orders o on o.id = sa.order_id), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_transactions_list(uuid, date, date, uuid, text, integer, integer, uuid) from public, anon;
grant execute on function public.inventory_transactions_list(uuid, date, date, uuid, text, integer, integer, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit (data_change_log) and the owner's change log: transfers join group "inventory".
-- ---------------------------------------------------------------------------
drop trigger if exists audit_data_change on public.inventory_transfers;
create trigger audit_data_change after insert or update or delete on public.inventory_transfers
  for each row execute function public.audit_data_change('id', 'request_key');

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
    'stores', 'store_members', 'store_staff_invitations', 'store_promotions', 'product_costs', 'store_expenses', 'order_adjustments',
    'inventory_ingredients', 'inventory_suppliers', 'inventory_receipts', 'inventory_issues', 'inventory_counts', 'inventory_warehouses',
    'inventory_recipes', 'inventory_transfers'];
  tables text[] := case p_group
    when 'bank' then array['store_payment_methods']
    when 'menu' then array['products', 'product_options', 'product_option_groups']
    when 'store' then array['stores']
    when 'staff' then array['store_members', 'store_staff_invitations']
    when 'promotions' then array['store_promotions']
    when 'finance' then array['product_costs', 'store_expenses', 'order_adjustments']
    when 'inventory' then array['inventory_ingredients', 'inventory_suppliers', 'inventory_receipts', 'inventory_issues', 'inventory_counts',
      'inventory_warehouses', 'inventory_recipes', 'inventory_transfers']
    else store_tables
  end;
  hidden constant text[] := array['id', 'store_id', 'user_id', 'invited_by', 'created_by', 'billing_owner_id', 'granted_by', 'group_id', 'product_id',
    'order_id', 'receipt_path', 'updated_by', 'warehouse_id', 'supplier_id', 'image_path', 'confirmed_by', 'from_warehouse_id', 'to_warehouse_id'];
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
        when 'inventory_ingredients' then coalesce((select x.name from public.inventory_ingredients x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'inventory_suppliers' then coalesce((select x.name from public.inventory_suppliers x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new')
        when 'inventory_receipts' then coalesce((select x.code from public.inventory_receipts x where x.id::text = p.row_key), p.changes ->> 'code')
        when 'inventory_issues' then coalesce((select x.code from public.inventory_issues x where x.id::text = p.row_key), p.changes ->> 'code')
        when 'inventory_counts' then coalesce((select x.code from public.inventory_counts x where x.id::text = p.row_key), p.changes ->> 'code')
        when 'inventory_warehouses' then coalesce((select x.name from public.inventory_warehouses x where x.id::text = p.row_key), p.changes ->> 'name')
        when 'inventory_recipes' then coalesce(
          (select coalesce(x.name, (select pp.name from public.products pp where pp.id = x.product_id)) from public.inventory_recipes x where x.id::text = p.row_key),
          p.changes ->> 'name', p.changes -> 'name' ->> 'new', 'Công thức đã xóa')
        when 'inventory_transfers' then coalesce((select x.code from public.inventory_transfers x where x.id::text = p.row_key), p.changes ->> 'code')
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

commit;
