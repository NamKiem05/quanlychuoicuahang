-- Cost of goods = value taken out of the stock.
--
-- Once a store deducts stock by order ("Tự trừ kho theo đơn", 202612240002), the finance ledger takes the cost
-- of every dish line that took ingredients out of the stock from that deduction, instead of the dish cost
-- (typed or by recipe). The stock ledger and the profit report then show the same cost of goods.
--   * Each dish line's share is kept when the sale is posted (inventory_sale_items, never changed), so a recipe
--     changed later cannot move it. An ingredient's value is shared by the lines' use of it, and the lines are
--     rounded so they add up to the sale.
--   * Dish lines without a recipe keep the dish cost of the cost page.
--   * The order's finance row is set right after the stock posting. When it was recognised before (the
--     usual case: the finance trigger runs first), the cost difference is a 'stock_cost' row on the day the
--     order was recognised. An order paid later is recognised with the stock cost at once.
--   * Orders posted before this migration are given their line shares from the current recipes, then re-posted.
begin;

alter table public.financial_entries drop constraint financial_entries_reason_check;
alter table public.financial_entries add constraint financial_entries_reason_check
  check (reason in ('recognize', 'reverse', 'adjust', 'cost_fill', 'stock_cost'));

create table public.inventory_sale_items (
  sale_id uuid not null references public.inventory_sales(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  order_item_id uuid not null,
  cost_vnd bigint not null,
  primary key (sale_id, order_item_id)
);
create index inventory_sale_items_item_idx on public.inventory_sale_items (order_item_id);
alter table public.inventory_sale_items enable row level security;
revoke all on table public.inventory_sale_items from public, anon, authenticated;
create trigger inventory_sale_items_immutable before update on public.inventory_sale_items
  for each row execute function public.inventory_ledger_immutable();

-- What each dish line of an order uses, unrounded (preps expanded, waste included): inventory_orders_usage per line.
create or replace function public.inventory_order_item_usage(p_order uuid)
returns table (order_item_id uuid, ingredient_id uuid, qty numeric)
language sql stable security definer set search_path = '' as $$
  with recursive usage (order_item_id, ingredient_id, prep_id, qty, depth) as (
    select oi.id, l.ingredient_id, l.prep_id, l.quantity * (1 + l.waste_pct / 100) * oi.quantity, 0
    from public.order_items oi
    join public.inventory_recipes r on r.kind = 'dish' and r.product_id = oi.product_id and r.store_id = oi.store_id
    join public.inventory_recipe_lines l on l.recipe_id = r.id
    where oi.order_id = p_order
    union all
    select u.order_item_id, l.ingredient_id, l.prep_id, u.qty / r.yield_qty * l.quantity * (1 + l.waste_pct / 100), u.depth + 1
    from usage u
    join public.inventory_recipes r on r.id = u.prep_id
    join public.inventory_recipe_lines l on l.recipe_id = r.id
    where u.depth < 6
  )
  select u.order_item_id, u.ingredient_id, sum(u.qty)
  from usage u where u.ingredient_id is not null
  group by u.order_item_id, u.ingredient_id;
$$;
revoke all on function public.inventory_order_item_usage(uuid) from public, anon, authenticated;

-- Keeps each dish line's share of a posted sale. Internal; a line already kept changes nothing.
create or replace function public.inventory_record_sale_items(p_sale uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.inventory_sales;
  v_rows integer;
begin
  select * into v_sale from public.inventory_sales s where s.id = p_sale and s.status = 'posted';
  if not found then return 0; end if;
  with use as (
    select * from public.inventory_order_item_usage(v_sale.order_id)
  ), total as (
    select u.ingredient_id, sum(u.qty) as qty from use u group by u.ingredient_id
  ), item as (
    select u.order_item_id,
      sum(case when t.qty > 0 then coalesce(sl.value, 0) * u.qty / t.qty else 0 end) as value
    from use u
    join total t on t.ingredient_id = u.ingredient_id
    left join public.inventory_sale_lines sl on sl.sale_id = v_sale.id and sl.ingredient_id = u.ingredient_id
    group by u.order_item_id
  ), running as (
    select i.order_item_id, oi.created_at, round(sum(i.value) over (order by oi.created_at, oi.id)) as upto, oi.id
    from item i join public.order_items oi on oi.id = i.order_item_id
  )
  insert into public.inventory_sale_items (sale_id, store_id, order_item_id, cost_vnd)
  select v_sale.id, v_sale.store_id, r.order_item_id,
    (r.upto - coalesce(lag(r.upto) over (order by r.created_at, r.id), 0))::bigint
  from running r
  on conflict (sale_id, order_item_id) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;
revoke all on function public.inventory_record_sale_items(uuid) from public, anon, authenticated;

-- finance_post_order (202612230001) learns the stock cost.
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
  v_stock bigint;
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
    v_stock := null;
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
      -- Taken from the stock (202612240004): the cost is the value this line took out of the stock.
      select sum(si.cost_vnd)::bigint into v_stock
      from public.inventory_sale_items si
      join public.inventory_sales s on s.id = si.sale_id and s.status = 'posted'
      where s.order_id = o.id and si.order_item_id = it.id;
      if v_stock is not null then
        t_cost := v_stock; t_uncosted := 0;
      elsif prev.q > 0 and not (p_refill and prev.u > 0) then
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
      v_line_at := case when (p_refill or v_stock is not null) and prev.q > 0 and t_qty = prev.q and t_gross = prev.g and t_disc = prev.d and t_ref = prev.r
        then coalesce(prev.first_at, v_at) else v_at end;
      insert into public.financial_entries (store_id, order_id, line, order_item_id, product_id, product_name,
        quantity, gross_vnd, discount_vnd, refund_vnd, cost_vnd, uncosted_qty, reason, recognized_at, business_date)
      values (o.store_id, o.id, 'item', it.id, it.product_id, it.product_name_snapshot,
        t_qty - prev.q, t_gross - prev.g, t_disc - prev.d, t_ref - prev.r, t_cost - prev.c, t_uncosted - prev.u,
        case when prev.q = 0 and t_qty > 0 then 'recognize'
          when t_qty = 0 and prev.q > 0 then 'reverse'
          when v_line_at is distinct from v_at then case when v_stock is not null then 'stock_cost' else 'cost_fill' end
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

-- inventory_post_sale (202612240002) keeps the line shares and posts the finance row.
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
  perform public.inventory_record_sale_items(v_sale.id);
  -- The finance ledger takes this cost now (202612240004). Never in the way of the stock posting: a failure is
  -- queued for the finance retry, like the finance trigger does.
  begin
    perform public.finance_post_order(p_order);
  exception when others then
    insert into public.finance_resync_queue (order_id, store_id, error)
    values (p_order, v_order.store_id, left(sqlerrm, 500))
    on conflict (order_id) do update set error = excluded.error, failed_at = now(),
      attempts = public.finance_resync_queue.attempts + 1;
  end;
  return jsonb_build_object('status', 'posted', 'id', v_sale.id);
end;
$$;
revoke all on function public.inventory_post_sale(uuid) from public, anon, authenticated;

-- Sales posted before: their line shares from the current recipes, then the finance rows.
do $$
declare
  r record;
begin
  for r in select s.id, s.order_id from public.inventory_sales s where s.status = 'posted' order by s.created_at loop
    perform public.inventory_record_sale_items(r.id);
    perform public.finance_post_order(r.order_id);
  end loop;
end;
$$;

commit;
