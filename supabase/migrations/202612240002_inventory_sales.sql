-- Ingredient inventory, phase 3a: stock follows sales.
--
-- When the owner turns it on ("Tự trừ kho theo đơn"), every order that becomes completed from that
-- moment takes its ingredients out of the sales warehouse, by the dish recipes (preps expanded to their
-- raw ingredients, waste included). Orders being made (confirmed … out for delivery) are "reserved".
--   * Never in the way of an order: the posting runs in an exception block; a failure is kept for retry.
--   * Once per order (inventory_sales.order_id is unique; ledger lines are unique per kind and line).
--   * A sale may take more than the stock: the balance goes negative at the current cost and the next
--     stock-in sets the average from its own price. Receipts, issues and counts still refuse to go below zero.
--   * Cancelled orders are not deducted, even after cooking: the kitchen records an issue if needed.
--   * Option recipes (toppings, sizes) are not part of this: dishes are deducted by their base recipe.
-- The switch is inventory_warehouses.sales_since (audited with the warehouse); phase 3b will let the owner
-- pick which warehouse sales take from.
begin;

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
alter table public.inventory_transactions drop constraint inventory_transactions_kind_check;
alter table public.inventory_transactions add constraint inventory_transactions_kind_check
  check (kind in ('receipt', 'issue', 'count', 'sale'));

-- A balance below zero (sales only) carries a value at or below zero.
alter table public.inventory_balances drop constraint inventory_balances_qty_check;
alter table public.inventory_balances drop constraint inventory_balances_value_check;
alter table public.inventory_balances add constraint inventory_balances_sign_check
  check ((qty >= 0 and value >= 0) or (qty < 0 and value <= 0));

-- Set: completed orders take stock from this warehouse, from this moment. At most one per store.
alter table public.inventory_warehouses add column sales_since timestamptz;
create unique index inventory_warehouses_sales_idx on public.inventory_warehouses (store_id) where sales_since is not null;

create table public.inventory_sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  order_id uuid not null unique,
  warehouse_id uuid not null,
  status text not null check (status in ('posted', 'failed')),
  occurred_on date not null,
  items integer not null default 0,
  -- Order lines whose dish has no recipe (or an empty one): nothing was taken for them.
  unrecipe_items integer not null default 0,
  value numeric(18, 4) not null default 0,
  error text check (error is null or char_length(error) <= 500),
  attempts integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (order_id, store_id) references public.orders(id, store_id) on delete cascade,
  foreign key (warehouse_id, store_id) references public.inventory_warehouses(id, store_id)
);
create index inventory_sales_store_idx on public.inventory_sales (store_id, occurred_on desc, created_at desc);
create index inventory_sales_failed_idx on public.inventory_sales (store_id) where status = 'failed';

create table public.inventory_sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.inventory_sales(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  ingredient_id uuid not null,
  qty numeric(18, 3) not null check (qty > 0),
  qty_before numeric(18, 3) not null,
  unit_cost numeric(18, 4) not null,
  value numeric(18, 4) not null,
  unique (sale_id, ingredient_id),
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id)
);

alter table public.inventory_sales enable row level security;
alter table public.inventory_sale_lines enable row level security;
revoke all on table public.inventory_sales, public.inventory_sale_lines from anon, authenticated;
create trigger inventory_sales_set_updated_at before update on public.inventory_sales
  for each row execute function public.set_updated_at();
create trigger inventory_sale_lines_immutable before update on public.inventory_sale_lines
  for each row execute function public.inventory_ledger_immutable();

-- ---------------------------------------------------------------------------
-- Posting: inventory_post learns the negative sale
-- ---------------------------------------------------------------------------
/*
 * Posts one stock movement: a ledger row, the new balance and the lots, in the caller's transaction.
 *   p_qty > 0: stock in, worth p_value (receipt line value with its share of shipping, or a count gain);
 *              a lot is opened for it. Into a negative balance, the stock left takes the new unit price.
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
    values (p_store, p_warehouse, p_ingredient, case when p_kind = 'receipt' then 'receipt' else 'count' end, p_line, p_on, p_expiry,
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
-- What orders use: dish recipes × quantity, preps expanded per unit of their yield, waste included.
-- ---------------------------------------------------------------------------
create or replace function public.inventory_orders_usage(p_orders uuid[])
returns table (ingredient_id uuid, qty numeric)
language sql stable security definer set search_path = '' as $$
  with recursive dish as (
    select r.id as recipe_id, sum(oi.quantity)::numeric as factor
    from public.order_items oi
    join public.inventory_recipes r on r.kind = 'dish' and r.product_id = oi.product_id and r.store_id = oi.store_id
    where oi.order_id = any (p_orders)
    group by r.id
  ), usage (ingredient_id, prep_id, qty, depth) as (
    select l.ingredient_id, l.prep_id, l.quantity * (1 + l.waste_pct / 100) * d.factor, 0
    from dish d join public.inventory_recipe_lines l on l.recipe_id = d.recipe_id
    union all
    select l.ingredient_id, l.prep_id, u.qty / r.yield_qty * l.quantity * (1 + l.waste_pct / 100), u.depth + 1
    from usage u
    join public.inventory_recipes r on r.id = u.prep_id
    join public.inventory_recipe_lines l on l.recipe_id = r.id
    where u.depth < 6
  )
  select u.ingredient_id, round(sum(u.qty), 3)
  from usage u where u.ingredient_id is not null
  group by u.ingredient_id
  having round(sum(u.qty), 3) > 0;
$$;
revoke all on function public.inventory_orders_usage(uuid[]) from public, anon, authenticated;

-- Reserved: what the store's orders being made will take (only while sales take stock).
create or replace function public.inventory_reserved(p_store uuid)
returns table (ingredient_id uuid, qty numeric)
language sql stable security definer set search_path = '' as $$
  select u.ingredient_id, u.qty
  from public.inventory_orders_usage(array(
    select o.id from public.orders o
    where o.store_id = p_store and o.status in ('confirmed', 'preparing', 'ready', 'out_for_delivery')
      and o.created_at >= now() - interval '7 days'
      and exists (select 1 from public.inventory_warehouses w where w.store_id = p_store and w.sales_since is not null))) u;
$$;
revoke all on function public.inventory_reserved(uuid) from public, anon, authenticated;

/*
 * Takes one completed order out of the sales warehouse. Internal: called by the order trigger and by the
 * owner's retry. Returns {status: off | not_completed | already | posted, id}.
 */
create or replace function public.inventory_post_sale(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_warehouse uuid;
  v_sale public.inventory_sales;
  v_on date;
  v_items integer;
  v_missing integer;
  v_use record;
  v_line uuid;
  v_before numeric;
  v_cost numeric;
  v_value numeric := 0;
  v_delta numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_order::text, 7194));
  select * into v_order from public.orders o where o.id = p_order;
  if not found or v_order.status <> 'completed' then return jsonb_build_object('status', 'not_completed'); end if;
  select * into v_sale from public.inventory_sales s where s.order_id = p_order;
  if found and v_sale.status = 'posted' then return jsonb_build_object('status', 'already', 'id', v_sale.id); end if;
  if v_sale.id is null then
    select w.id into v_warehouse from public.inventory_warehouses w where w.store_id = v_order.store_id and w.sales_since is not null;
    if v_warehouse is null or not public.merchant_plan_has_feature(v_order.store_id, 'inventory') then
      return jsonb_build_object('status', 'off');
    end if;
  else
    v_warehouse := v_sale.warehouse_id;
  end if;

  v_on := public.finance_business_date(now());
  select count(*), count(*) filter (where not exists (
      select 1 from public.inventory_recipes r join public.inventory_recipe_lines l on l.recipe_id = r.id
      where r.kind = 'dish' and r.product_id = oi.product_id and r.store_id = oi.store_id))
    into v_items, v_missing
  from public.order_items oi where oi.order_id = p_order;

  if v_sale.id is null then
    insert into public.inventory_sales (store_id, order_id, warehouse_id, status, occurred_on, items, unrecipe_items)
    values (v_order.store_id, p_order, v_warehouse, 'posted', v_on, v_items, v_missing)
    returning * into v_sale;
  else
    update public.inventory_sales s set status = 'posted', occurred_on = v_on, items = v_items, unrecipe_items = v_missing,
      error = null, attempts = s.attempts + 1
    where s.id = v_sale.id returning * into v_sale;
  end if;

  for v_use in select u.ingredient_id, u.qty from public.inventory_orders_usage(array[p_order]) u order by u.ingredient_id loop
    v_line := gen_random_uuid();
    select coalesce((select b.qty from public.inventory_balances b where b.warehouse_id = v_warehouse and b.ingredient_id = v_use.ingredient_id), 0)
      into v_before;
    v_cost := public.inventory_post(v_order.store_id, v_warehouse, v_use.ingredient_id, 'sale', v_sale.id, v_line, v_on, -v_use.qty, null, null);
    select -t.value_delta into v_delta from public.inventory_transactions t where t.kind = 'sale' and t.source_line_id = v_line;
    insert into public.inventory_sale_lines (id, sale_id, store_id, ingredient_id, qty, qty_before, unit_cost, value)
    values (v_line, v_sale.id, v_order.store_id, v_use.ingredient_id, v_use.qty, v_before, v_cost, v_delta);
    v_value := v_value + v_delta;
  end loop;
  update public.inventory_sales s set value = v_value where s.id = v_sale.id;
  return jsonb_build_object('status', 'posted', 'id', v_sale.id);
end;
$$;
revoke all on function public.inventory_post_sale(uuid) from public, anon, authenticated;

-- The order trigger: cheap when the store does not use it; a failure never blocks the order.
create or replace function public.inventory_orders_completed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_warehouse uuid;
begin
  if new.status <> 'completed' then return null; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'completed' then return null; end if;
  end if;
  select w.id into v_warehouse from public.inventory_warehouses w where w.store_id = new.store_id and w.sales_since is not null;
  if v_warehouse is null then return null; end if;
  begin
    perform public.inventory_post_sale(new.id);
  exception when others then
    insert into public.inventory_sales (store_id, order_id, warehouse_id, status, occurred_on, error)
    values (new.store_id, new.id, v_warehouse, 'failed', public.finance_business_date(now()), left(sqlerrm, 500))
    on conflict (order_id) do update set error = excluded.error, attempts = public.inventory_sales.attempts + 1
    where public.inventory_sales.status = 'failed';
  end;
  return null;
end;
$$;
revoke all on function public.inventory_orders_completed() from public, anon, authenticated;
drop trigger if exists inventory_orders_completed on public.orders;
create trigger inventory_orders_completed after insert or update of status on public.orders
  for each row execute function public.inventory_orders_completed();

-- ---------------------------------------------------------------------------
-- Owner switch and retry
-- ---------------------------------------------------------------------------
create or replace function public.inventory_set_sales_deduct(p_store uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_warehouse uuid;
  v_since timestamptz;
begin
  perform public.inventory_require_cost(p_store);
  if p_on then
    select w.id, w.sales_since into v_warehouse, v_since from public.inventory_warehouses w
    where w.store_id = p_store and w.sales_since is not null;
    if v_warehouse is null then
      v_warehouse := public.inventory_default_warehouse(p_store);
      update public.inventory_warehouses w set sales_since = now(), updated_at = now() where w.id = v_warehouse
      returning w.sales_since into v_since;
    end if;
  else
    update public.inventory_warehouses w set sales_since = null, updated_at = now() where w.store_id = p_store and w.sales_since is not null;
  end if;
  return jsonb_build_object('on', p_on, 'since', v_since);
end;
$$;
revoke all on function public.inventory_set_sales_deduct(uuid, boolean) from public, anon;
grant execute on function public.inventory_set_sales_deduct(uuid, boolean) to authenticated;

-- Posts the failed sales again (with today's recipes and costs). Returns how many were posted.
create or replace function public.inventory_retry_sales(p_store uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale record;
  v_posted integer := 0;
  v_failed integer := 0;
begin
  perform public.inventory_require(p_store);
  for v_sale in select s.id, s.order_id from public.inventory_sales s where s.store_id = p_store and s.status = 'failed'
    order by s.created_at limit 50 loop
    begin
      perform public.inventory_post_sale(v_sale.order_id);
      v_posted := v_posted + 1;
    exception when others then
      update public.inventory_sales s set error = left(sqlerrm, 500), attempts = s.attempts + 1 where s.id = v_sale.id;
      v_failed := v_failed + 1;
    end;
  end loop;
  return jsonb_build_object('posted', v_posted, 'failed', v_failed);
end;
$$;
revoke all on function public.inventory_retry_sales(uuid) from public, anon;
grant execute on function public.inventory_retry_sales(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Readers
-- ---------------------------------------------------------------------------
-- Sales taken from stock, newest first; money for the owner only.
create or replace function public.inventory_sales_list(p_store uuid, p_from date, p_to date, p_status text, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  perform public.finance_check_range(p_from, p_to, 366);
  v_owner := public.inventory_can_see_cost(p_store);
  with base as (
    select s.* from public.inventory_sales s
    where s.store_id = p_store and s.occurred_on between p_from and p_to and (nullif(p_status, '') is null or s.status = p_status)
  )
  select jsonb_build_object('total', (select count(*) from base), 'can_see_cost', v_owner,
    'failed', (select count(*) from public.inventory_sales s where s.store_id = p_store and s.status = 'failed'),
    'value', case when v_owner then (select round(coalesce(sum(value), 0), 0) from base where status = 'posted') end,
    'unrecipe', (select coalesce(sum(unrecipe_items), 0) from base where status = 'posted'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'order_id', b.order_id, 'code', o.public_code,
        'status', b.status, 'occurred_on', b.occurred_on, 'created_at', b.created_at, 'items', b.items, 'unrecipe_items', b.unrecipe_items,
        'lines', (select count(*) from public.inventory_sale_lines l where l.sale_id = b.id),
        'negative', (select count(*) from public.inventory_sale_lines l where l.sale_id = b.id and l.qty_before < l.qty),
        'value', case when v_owner then round(b.value, 0) end, 'failed', b.status = 'failed') order by b.created_at desc)
      from (select * from base order by created_at desc
        limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b
      join public.orders o on o.id = b.order_id), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_sales_list(uuid, date, date, text, integer, integer) from public, anon;
grant execute on function public.inventory_sales_list(uuid, date, date, text, integer, integer) to authenticated;

-- One sale: the order's dishes (with or without recipe) and the ingredients taken.
create or replace function public.inventory_sale(p_store uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_sale public.inventory_sales;
  v_order public.orders;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  select * into v_sale from public.inventory_sales s where s.id = p_id and s.store_id = p_store;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  select * into v_order from public.orders o where o.id = v_sale.order_id;
  return jsonb_build_object('can_see_cost', v_owner,
    'id', v_sale.id, 'order_id', v_sale.order_id, 'code', v_order.public_code, 'status', v_sale.status,
    'occurred_on', v_sale.occurred_on, 'created_at', v_sale.created_at, 'items', v_sale.items, 'unrecipe_items', v_sale.unrecipe_items,
    'value', case when v_owner then round(v_sale.value, 0) end, 'attempts', v_sale.attempts,
    'warehouse', (select w.name from public.inventory_warehouses w where w.id = v_sale.warehouse_id),
    'dishes', coalesce((select jsonb_agg(jsonb_build_object('name', oi.product_name_snapshot, 'quantity', oi.quantity,
        'product_id', oi.product_id,
        'has_recipe', exists (select 1 from public.inventory_recipes r join public.inventory_recipe_lines l on l.recipe_id = r.id
          where r.kind = 'dish' and r.product_id = oi.product_id and r.store_id = oi.store_id)) order by oi.created_at, oi.id)
      from public.order_items oi where oi.order_id = v_sale.order_id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'name', i.name, 'code', i.code, 'unit', i.base_unit,
        'qty', l.qty, 'qty_before', l.qty_before,
        'unit_cost', case when v_owner then l.unit_cost end, 'value', case when v_owner then round(l.value, 0) end) order by i.name)
      from public.inventory_sale_lines l join public.inventory_ingredients i on i.id = l.ingredient_id where l.sale_id = v_sale.id), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_sale(uuid, uuid) from public, anon;
grant execute on function public.inventory_sale(uuid, uuid) to authenticated;

-- Ingredients used in a period, by where they went: sales (recipes), issues, count differences.
-- The count difference against sales shows how far the recipes are from what the kitchen really uses.
create or replace function public.inventory_usage_report(p_store uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
begin
  perform public.inventory_require(p_store);
  perform public.finance_check_range(p_from, p_to, 366);
  v_owner := public.inventory_can_see_cost(p_store);
  return jsonb_build_object('can_see_cost', v_owner,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.ingredient_id, 'name', i.name, 'code', i.code, 'unit', i.base_unit,
        'received', x.received, 'sold', x.sold, 'issued', x.issued, 'counted', x.counted,
        'sold_value', case when v_owner then round(x.sold_value, 0) end,
        'issued_value', case when v_owner then round(x.issued_value, 0) end,
        'counted_value', case when v_owner then round(x.counted_value, 0) end) order by i.category, i.name)
      from (select t.ingredient_id,
          coalesce(sum(t.qty_delta) filter (where t.kind = 'receipt'), 0) as received,
          coalesce(-sum(t.qty_delta) filter (where t.kind = 'sale'), 0) as sold,
          coalesce(-sum(t.qty_delta) filter (where t.kind = 'issue'), 0) as issued,
          coalesce(sum(t.qty_delta) filter (where t.kind = 'count'), 0) as counted,
          coalesce(-sum(t.value_delta) filter (where t.kind = 'sale'), 0) as sold_value,
          coalesce(-sum(t.value_delta) filter (where t.kind = 'issue'), 0) as issued_value,
          coalesce(sum(t.value_delta) filter (where t.kind = 'count'), 0) as counted_value
        from public.inventory_transactions t
        where t.store_id = p_store and t.occurred_on between p_from and p_to
        group by t.ingredient_id) x
      join public.inventory_ingredients i on i.id = x.ingredient_id), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_usage_report(uuid, date, date) from public, anon;
grant execute on function public.inventory_usage_report(uuid, date, date) to authenticated;

-- Ingredient list: as before, plus reserved and available stock.
create or replace function public.inventory_ingredients_list(
  p_store uuid, p_search text, p_category text, p_filter text, p_limit integer, p_offset integer
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_result jsonb;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  with stock as (
    select b.ingredient_id, sum(b.qty) as qty, sum(b.value) as value
    from public.inventory_balances b where b.store_id = p_store group by b.ingredient_id
  ), reserved as (
    select r.ingredient_id, r.qty from public.inventory_reserved(p_store) r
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
    'sales_on', exists (select 1 from public.inventory_warehouses w where w.store_id = p_store and w.sales_since is not null),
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
revoke all on function public.inventory_ingredients_list(uuid, text, text, text, integer, integer) from public, anon;
grant execute on function public.inventory_ingredients_list(uuid, text, text, text, integer, integer) to authenticated;

-- Overview: as before, plus the sales switch, failed sales, negative stock, and sales in the recent rows.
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
    'sales', (select jsonb_build_object('since', w.sales_since,
        'failed', (select count(*) from public.inventory_sales s where s.store_id = p_store and s.status = 'failed'),
        'today', (select count(*) from public.inventory_sales s where s.store_id = p_store and s.status = 'posted' and s.occurred_on = v_today),
        'unrecipe', (select coalesce(sum(s.unrecipe_items), 0) from public.inventory_sales s
          where s.store_id = p_store and s.status = 'posted' and s.occurred_on > v_today - 7))
      from (select (select x.sales_since from public.inventory_warehouses x where x.store_id = p_store and x.sales_since is not null) as sales_since) w),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'base_unit', s.base_unit,
        'qty', s.qty, 'min_stock', s.min_stock) order by (s.qty > 0), s.qty / nullif(s.min_stock, 0) nulls first, s.name)
      from (select * from stock where qty <= 0 or (min_stock > 0 and qty <= min_stock)
        order by (qty > 0), qty / nullif(min_stock, 0) nulls first, name limit 12) s), '[]'::jsonb),
    'lots', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'name', l.name, 'base_unit', l.base_unit,
        'expiry_date', l.expiry_date, 'qty', l.qty_remaining) order by l.expiry_date, l.name)
      from (select * from lots order by expiry_date, name limit 12) l), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(m order by m.id desc) from (
        select t.id, t.kind, t.occurred_on, t.created_at, t.qty_delta, i.name, i.base_unit,
          case when v_owner then round(t.value_delta, 0) end as value_delta, coalesce(r.code, s.code, c.code, o.public_code) as document
        from public.inventory_transactions t join public.inventory_ingredients i on i.id = t.ingredient_id
        left join public.inventory_receipts r on t.kind = 'receipt' and r.id = t.source_id
        left join public.inventory_issues s on t.kind = 'issue' and s.id = t.source_id
        left join public.inventory_counts c on t.kind = 'count' and c.id = t.source_id
        left join public.inventory_sales sa on t.kind = 'sale' and sa.id = t.source_id
        left join public.orders o on o.id = sa.order_id
        where t.store_id = p_store order by t.id desc limit 10) m), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_overview(uuid) from public, anon;
grant execute on function public.inventory_overview(uuid) to authenticated;

-- Ledger list: sales show their order code.
create or replace function public.inventory_transactions_list(
  p_store uuid, p_from date, p_to date, p_ingredient uuid, p_kind text, p_limit integer, p_offset integer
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
      and (p_ingredient is null or t.ingredient_id = p_ingredient) and (nullif(p_kind, '') is null or t.kind = p_kind)
  )
  select jsonb_build_object('total', (select count(*) from base), 'can_see_cost', v_owner,
    'value_in', case when v_owner then (select round(coalesce(sum(value_delta) filter (where value_delta > 0), 0), 0) from base) end,
    'value_out', case when v_owner then (select round(coalesce(-sum(value_delta) filter (where value_delta < 0), 0), 0) from base) end,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'occurred_on', b.occurred_on, 'created_at', b.created_at,
        'ingredient_id', b.ingredient_id, 'ingredient', i.name, 'code', i.code, 'base_unit', i.base_unit,
        'qty_delta', b.qty_delta, 'qty_after', b.qty_after,
        'unit_cost', case when v_owner then b.unit_cost end, 'value_delta', case when v_owner then round(b.value_delta, 0) end,
        'document_id', b.source_id, 'document', coalesce(r.code, s.code, c.code, o.public_code),
        'detail', case b.kind when 'issue' then s.kind else null end,
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = b.created_by)) order by b.occurred_on desc, b.id desc)
      from (select * from base order by occurred_on desc, id desc
        limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b
      join public.inventory_ingredients i on i.id = b.ingredient_id
      left join public.inventory_receipts r on b.kind = 'receipt' and r.id = b.source_id
      left join public.inventory_issues s on b.kind = 'issue' and s.id = b.source_id
      left join public.inventory_counts c on b.kind = 'count' and c.id = b.source_id
      left join public.inventory_sales sa on b.kind = 'sale' and sa.id = b.source_id
      left join public.orders o on o.id = sa.order_id), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_transactions_list(uuid, date, date, uuid, text, integer, integer) from public, anon;
grant execute on function public.inventory_transactions_list(uuid, date, date, uuid, text, integer, integer) to authenticated;

-- Reconciliation: a negative balance has no lots left.
create or replace function public.inventory_reconcile(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform public.inventory_require_cost(p_store);
  with ledger as (
    select t.warehouse_id, t.ingredient_id, sum(t.qty_delta) as qty, sum(t.value_delta) as value
    from public.inventory_transactions t where t.store_id = p_store group by t.warehouse_id, t.ingredient_id
  ), lots as (
    select l.warehouse_id, l.ingredient_id, sum(l.qty_remaining) as qty
    from public.inventory_lots l where l.store_id = p_store group by l.warehouse_id, l.ingredient_id
  ), joined as (
    select coalesce(b.ingredient_id, g.ingredient_id) as ingredient_id, coalesce(b.qty, 0) as balance_qty, coalesce(b.value, 0) as balance_value,
      coalesce(g.qty, 0) as ledger_qty, coalesce(g.value, 0) as ledger_value, coalesce(l.qty, 0) as lot_qty
    from public.inventory_balances b
    full join ledger g on g.warehouse_id = b.warehouse_id and g.ingredient_id = b.ingredient_id
    left join lots l on l.warehouse_id = coalesce(b.warehouse_id, g.warehouse_id) and l.ingredient_id = coalesce(b.ingredient_id, g.ingredient_id)
    where coalesce(b.store_id, p_store) = p_store
  )
  select jsonb_build_object('checked', (select count(*) from joined),
    'mismatches', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', j.ingredient_id,
        'name', (select i.name from public.inventory_ingredients i where i.id = j.ingredient_id),
        'balance_qty', j.balance_qty, 'ledger_qty', j.ledger_qty, 'lot_qty', j.lot_qty,
        'balance_value', j.balance_value, 'ledger_value', j.ledger_value))
      from joined j where j.balance_qty <> j.ledger_qty or j.balance_value <> j.ledger_value
        or j.lot_qty <> greatest(j.balance_qty, 0)), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_reconcile(uuid) from public, anon;
grant execute on function public.inventory_reconcile(uuid) to authenticated;

commit;
