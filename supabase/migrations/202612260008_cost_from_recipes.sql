-- Dish cost comes from the ingredients only (2026-12-26, the owner's decision): no typed cost any more.
--
--   * A dish with a recipe whose every line has a price gets its cost from the recipe, written to
--     product_costs (method 'recipe') whenever the recipe or an ingredient price changes. Saving a recipe
--     is enough: there is no "Tự tính theo công thức" switch any more.
--   * A dish without a recipe, or with a line that has no price, has no cost: product_costs has no row,
--     so new sales are counted as "chưa có giá vốn" (financial_entries.uncosted_qty) and the reports warn.
--     Once the recipe is complete, "Áp giá vốn cho đơn cũ" (finance_fill_missing_costs) fills them in.
--   * Orders already recognised keep the cost taken at the time (the ledger is never rewritten).
--   * When the store deducts stock by order (202612240004) the cost of a line with a recipe is still the
--     value taken out of the stock; this migration changes only the fallback (product_costs).
--   * Typed costs are removed: dishes with a recipe switch to it, the others lose their typed cost. Each
--     change is kept in product_cost_history (source 'system' for the removal of a typed cost).
--   * finance_set_product_costs and the 'direct' choice of inventory_set_dish_costing now refuse
--     ('typed costs removed', 22023), so an old page open in a browser cannot type a cost again.
--
-- Rollback (by hand): restore 202612240001's inventory_refresh_dish_costs, inventory_delete_recipe,
-- inventory_set_dish_costing, finance_set_product_costs and finance_costs. Removed typed costs are in
-- product_cost_history (old_cost_vnd of the 'system' rows).

-- Where a cost change came from: typed (manual), computed from the recipe, or this migration (system).
alter table public.product_cost_history drop constraint if exists product_cost_history_source_check;
alter table public.product_cost_history add constraint product_cost_history_source_check
  check (source in ('manual', 'recipe', 'system'));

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
  insert into public.product_cost_history (store_id, product_id, product_name, old_cost_vnd, new_cost_vnd, changed_by, source)
  values (v_row.store_id, v_row.product_id,
    coalesce((select p.name from public.products p where p.id = v_row.product_id), 'Món đã xóa'),
    case when tg_op <> 'INSERT' then old.unit_cost_vnd end,
    case when tg_op <> 'DELETE' then new.unit_cost_vnd end,
    auth.uid(),
    case current_setting('growdesk.cost_source', true) when 'recipe' then 'recipe' when 'system' then 'system' else 'manual' end);
  return null;
end;
$$;
revoke all on function public.record_product_cost_change() from public, anon, authenticated;

-- The cost of every dish recipe touched (preps passed on), whatever the dish was set to before.
create or replace function public.inventory_refresh_dish_costs(p_store uuid, p_recipes uuid[] default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_dish record;
  v_cost record;
  v_new bigint;
  v_changed integer := 0;
begin
  if p_recipes is not null and cardinality(p_recipes) = 0 then return 0; end if;
  perform set_config('growdesk.cost_source', 'recipe', true);
  for v_dish in
    with recursive affected (id) as (
      select r.id from public.inventory_recipes r where r.store_id = p_store and (p_recipes is null or r.id = any (p_recipes))
      union
      select l.recipe_id from public.inventory_recipe_lines l join affected a on l.prep_id = a.id
    )
    select r.id, r.product_id from public.inventory_recipes r
    join affected a on a.id = r.id
    where r.kind = 'dish' and r.store_id = p_store and r.product_id is not null
  loop
    select * into v_cost from public.inventory_recipe_cost(v_dish.id);
    if v_cost.cost is null or v_cost.missing > 0
      or not exists (select 1 from public.inventory_recipe_lines l where l.recipe_id = v_dish.id) then
      -- A line without a price: the dish has no cost until it has one.
      delete from public.product_costs pc where pc.product_id = v_dish.product_id;
    else
      v_new := least(round(v_cost.cost), 100000000)::bigint;
      insert into public.product_costs (product_id, store_id, unit_cost_vnd, method, updated_by)
      values (v_dish.product_id, p_store, v_new, 'recipe', auth.uid())
      on conflict (product_id) do update set unit_cost_vnd = excluded.unit_cost_vnd, method = 'recipe', updated_by = excluded.updated_by
      where public.product_costs.unit_cost_vnd is distinct from excluded.unit_cost_vnd or public.product_costs.method <> 'recipe';
    end if;
    if found then v_changed := v_changed + 1; end if;
  end loop;
  perform set_config('growdesk.cost_source', '', true);
  return v_changed;
end;
$$;
revoke all on function public.inventory_refresh_dish_costs(uuid, uuid[]) from public, anon, authenticated;

-- Deleting a dish's recipe leaves the dish without a cost.
create or replace function public.inventory_delete_recipe(p_store uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_recipe public.inventory_recipes;
begin
  perform public.inventory_require(p_store);
  select * into v_recipe from public.inventory_recipes r where r.id = p_id and r.store_id = p_store for update;
  if not found then raise exception 'recipe not found' using errcode = 'P0002'; end if;
  if v_recipe.kind = 'dish' then
    perform set_config('growdesk.cost_source', 'recipe', true);
    delete from public.product_costs pc where pc.product_id = v_recipe.product_id and pc.store_id = p_store;
    perform set_config('growdesk.cost_source', '', true);
  end if;
  delete from public.inventory_recipes r where r.id = p_id;
end;
$$;
revoke all on function public.inventory_delete_recipe(uuid, uuid) from public, anon;
grant execute on function public.inventory_delete_recipe(uuid, uuid) to authenticated;

-- Kept for pages still open: 'recipe' recomputes the cost now, 'direct' is refused.
create or replace function public.inventory_set_dish_costing(p_store uuid, p_product uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_recipe uuid;
begin
  perform public.inventory_require_cost(p_store);
  if p_method = 'direct' then raise exception 'typed costs removed' using errcode = '22023'; end if;
  if p_method is distinct from 'recipe' then raise exception 'invalid method' using errcode = '22023'; end if;
  select r.id into v_recipe from public.inventory_recipes r where r.product_id = p_product and r.store_id = p_store and r.kind = 'dish';
  if v_recipe is null then raise exception 'recipe has no lines' using errcode = '22023'; end if;
  perform public.inventory_refresh_dish_costs(p_store, array[v_recipe]);
  return jsonb_build_object('method', 'recipe',
    'unit_cost_vnd', (select pc.unit_cost_vnd from public.product_costs pc where pc.product_id = p_product));
end;
$$;
revoke all on function public.inventory_set_dish_costing(uuid, uuid, text) from public, anon;
grant execute on function public.inventory_set_dish_costing(uuid, uuid, text) to authenticated;

-- Typing a cost is gone; the finance access check runs first so another store still gets 42501.
create or replace function public.finance_set_product_costs(p_store uuid, p_items jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform public.finance_require_access(p_store);
  raise exception 'typed costs removed' using errcode = '22023';
end;
$$;
revoke all on function public.finance_set_product_costs(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finance_set_product_costs(uuid, jsonb) to authenticated;

-- The cost page (read only now): each dish's cost and the state of its recipe.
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
        'unit_cost_vnd', pc.unit_cost_vnd, 'cost_updated_at', pc.updated_at, 'method', coalesce(pc.method, 'recipe'),
        'has_recipe', r.id is not null,
        'recipe_missing', case when r.id is not null then coalesce(rc.missing, 0) end)
        order by c.sort_order nulls last, c.name nulls last, p.sort_order nulls last, p.name)
      from public.products p
      left join public.categories c on c.id = p.category_id
      left join public.product_costs pc on pc.product_id = p.id
      left join public.inventory_recipes r on r.product_id = p.id and r.kind = 'dish'
      left join lateral public.inventory_recipe_cost(r.id) rc on r.id is not null
      where p.store_id = p_store and p.status <> 'archived'), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('product_name', h.product_name, 'old_cost_vnd', h.old_cost_vnd,
        'new_cost_vnd', h.new_cost_vnd, 'changed_at', h.changed_at, 'source', h.source,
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

-- Existing data: every dish recipe gives its cost, then typed costs of dishes without a recipe go away.
do $$
declare
  v_store uuid;
begin
  for v_store in select distinct r.store_id from public.inventory_recipes r where r.kind = 'dish' loop
    perform public.inventory_refresh_dish_costs(v_store);
  end loop;
  perform set_config('growdesk.cost_source', 'system', true);
  delete from public.product_costs pc
  where not exists (select 1 from public.inventory_recipes r where r.product_id = pc.product_id and r.kind = 'dish');
  perform set_config('growdesk.cost_source', '', true);
end;
$$;
