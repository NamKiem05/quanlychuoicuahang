-- Ingredient inventory, phase 2 (decided 2026-12-24): recipes and dish cost from ingredients.
--
-- A recipe is either a dish's (one portion of a menu product) or a semi-finished item's ("prep": broth,
-- sauce, marinated meat), which has a yield (1 batch = 10 lít) and can be used inside other recipes.
-- Preps are cost-only: they have no stock and no production document; phase 3 deducts the raw
-- ingredients through them. Lines are in the ingredient's base unit (or the prep's yield unit) with
-- a waste percentage: the cost counts quantity × (1 + waste%). Every save that changes a recipe keeps
-- a frozen version with who made it.
--
-- Cost of an ingredient per base unit: the moving average of the stock (value / quantity), else the
-- last average the ledger recorded, else the reference price. A dish the owner switched to
-- "theo công thức" (product_costs.method = 'recipe') gets its cost written to product_costs whenever
-- its recipe or the cost of one of its ingredients changes; the change is kept in
-- product_cost_history with source 'recipe'. Orders already recognised keep the cost copied into the
-- finance ledger, so past reports do not move. A recipe with an ingredient without any price never
-- overwrites the dish cost.
--
-- Access: inventory.manage (owner, manager, kitchen) reads and edits recipe quantities; costs,
-- margins and switching a dish to recipe costing are for the owner only. Recipes only for the base
-- dish: options/toppings have no recipe yet. The order flow is not touched.
begin;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.inventory_recipes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (kind in ('dish', 'prep')),
  product_id uuid,
  name text,
  -- A dish recipe is one portion; a prep makes yield_qty of yield_unit per batch.
  yield_qty numeric(18, 3) not null default 1 check (yield_qty > 0 and yield_qty <= 1000000),
  yield_unit text not null default 'phần' check (char_length(btrim(yield_unit)) between 1 and 20),
  active boolean not null default true,
  version integer not null default 1 check (version >= 1),
  note text not null default '' check (char_length(note) <= 500),
  request_key uuid unique,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  foreign key (product_id, store_id) references public.products(id, store_id) on delete cascade,
  check ((kind = 'dish') = (product_id is not null)),
  check (kind = 'dish' or (name is not null and char_length(btrim(name)) between 2 and 120)),
  check (kind = 'prep' or yield_qty = 1)
);
create unique index inventory_recipes_product_idx on public.inventory_recipes (product_id) where kind = 'dish';
create unique index inventory_recipes_prep_name_idx on public.inventory_recipes (store_id, lower(btrim(name))) where kind = 'prep';
create index inventory_recipes_store_idx on public.inventory_recipes (store_id, kind);

create table public.inventory_recipe_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  recipe_id uuid not null,
  line_no integer not null check (line_no between 1 and 100),
  ingredient_id uuid,
  prep_id uuid,
  quantity numeric(18, 3) not null check (quantity > 0 and quantity <= 1000000),
  waste_pct numeric(5, 2) not null default 0 check (waste_pct >= 0 and waste_pct < 100),
  unique (recipe_id, line_no),
  foreign key (recipe_id, store_id) references public.inventory_recipes(id, store_id) on delete cascade,
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id),
  -- A prep used in a recipe cannot be deleted (23503).
  foreign key (prep_id, store_id) references public.inventory_recipes(id, store_id),
  check ((ingredient_id is null) <> (prep_id is null)),
  check (prep_id is distinct from recipe_id)
);
create index inventory_recipe_lines_ingredient_idx on public.inventory_recipe_lines (ingredient_id) where ingredient_id is not null;
create index inventory_recipe_lines_prep_idx on public.inventory_recipe_lines (prep_id) where prep_id is not null;

-- Frozen copies of each saved recipe (names copied, so a renamed ingredient keeps the old text here).
create table public.inventory_recipe_versions (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  recipe_id uuid not null,
  version integer not null,
  yield_qty numeric(18, 3) not null,
  yield_unit text not null,
  lines jsonb not null,
  note text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (recipe_id, version),
  foreign key (recipe_id, store_id) references public.inventory_recipes(id, store_id) on delete cascade
);
create index inventory_recipe_versions_recipe_idx on public.inventory_recipe_versions (recipe_id, version desc);

alter table public.inventory_recipes enable row level security;
alter table public.inventory_recipe_lines enable row level security;
alter table public.inventory_recipe_versions enable row level security;
revoke all on public.inventory_recipes, public.inventory_recipe_lines, public.inventory_recipe_versions from anon, authenticated;

create trigger inventory_recipes_set_updated_at before update on public.inventory_recipes
  for each row execute function public.set_updated_at();
create trigger inventory_recipe_versions_immutable before update on public.inventory_recipe_versions
  for each row execute function public.inventory_ledger_immutable();

-- Where a dish cost change came from: typed by the owner or computed from its recipe.
alter table public.product_cost_history add column if not exists source text not null default 'manual'
  check (source in ('manual', 'recipe'));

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
    case when current_setting('growdesk.cost_source', true) = 'recipe' then 'recipe' else 'manual' end);
  return null;
end;
$$;
revoke all on function public.record_product_cost_change() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Costing
-- ---------------------------------------------------------------------------
-- Cost of one base unit of an ingredient and where it comes from: 'average' (stock on hand),
-- 'last' (the last average in the ledger, stock now empty), 'reference' (price typed or last paid),
-- or null when nothing is known.
create or replace function public.inventory_unit_cost(p_ingredient uuid)
returns table (cost numeric, source text)
language sql stable security definer set search_path = '' as $$
  with known as (
    select
      (select sum(b.value) / sum(b.qty) from public.inventory_balances b where b.ingredient_id = p_ingredient
        having sum(b.qty) > 0 and sum(b.value) > 0) as average,
      (select t.unit_cost from public.inventory_transactions t
        where t.ingredient_id = p_ingredient and t.unit_cost > 0 order by t.id desc limit 1) as last,
      (select i.reference_price_vnd::numeric / coalesce(i.purchase_factor, 1) from public.inventory_ingredients i
        where i.id = p_ingredient) as reference
  )
  select coalesce(k.average, k.last, k.reference),
    case when k.average is not null then 'average' when k.last is not null then 'last' when k.reference is not null then 'reference' end
  from known k;
$$;
revoke all on function public.inventory_unit_cost(uuid) from public, anon, authenticated;

-- Cost of one batch of a recipe (one portion for a dish) and how many lines have no price (an
-- empty prep counts as one). Preps inside are costed per unit of their yield.
create or replace function public.inventory_recipe_cost(p_recipe uuid, p_depth integer default 0)
returns table (cost numeric, missing integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_line record;
  v_cost numeric := 0;
  v_missing integer := 0;
  v_lines integer := 0;
  v_unit numeric;
  v_sub record;
begin
  if p_depth > 6 then raise exception 'recipe nesting too deep' using errcode = '22023'; end if;
  for v_line in select l.* from public.inventory_recipe_lines l where l.recipe_id = p_recipe loop
    v_lines := v_lines + 1;
    if v_line.ingredient_id is not null then
      select u.cost into v_unit from public.inventory_unit_cost(v_line.ingredient_id) u;
    else
      select c.cost, c.missing into v_sub from public.inventory_recipe_cost(v_line.prep_id, p_depth + 1) c;
      v_missing := v_missing + v_sub.missing;
      select v_sub.cost / r.yield_qty into v_unit from public.inventory_recipes r where r.id = v_line.prep_id;
    end if;
    if v_unit is null then
      v_missing := v_missing + 1;
    else
      v_cost := v_cost + v_line.quantity * (1 + v_line.waste_pct / 100) * v_unit;
    end if;
  end loop;
  if v_lines = 0 then v_missing := v_missing + 1; end if;
  return query select round(v_cost, 4), v_missing;
end;
$$;
revoke all on function public.inventory_recipe_cost(uuid, integer) from public, anon, authenticated;

-- Writes the cost of the dishes on recipe costing whose recipe is, or uses (through preps), one of
-- p_recipes (all recipes of the store when null). Incomplete recipes keep the dish's last cost.
-- Returns the number of dish costs changed.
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
    join public.product_costs pc on pc.product_id = r.product_id and pc.method = 'recipe'
    where r.kind = 'dish' and r.store_id = p_store
  loop
    select * into v_cost from public.inventory_recipe_cost(v_dish.id);
    continue when v_cost.missing > 0;
    v_new := least(round(v_cost.cost), 100000000)::bigint;
    update public.product_costs pc set unit_cost_vnd = v_new, updated_by = auth.uid()
    where pc.product_id = v_dish.product_id and pc.unit_cost_vnd is distinct from v_new;
    if found then v_changed := v_changed + 1; end if;
  end loop;
  perform set_config('growdesk.cost_source', '', true);
  return v_changed;
end;
$$;
revoke all on function public.inventory_refresh_dish_costs(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.inventory_refresh_for_ingredient(p_store uuid, p_ingredient uuid)
returns integer language sql security definer set search_path = '' as $$
  select public.inventory_refresh_dish_costs(p_store,
    array(select distinct l.recipe_id from public.inventory_recipe_lines l where l.ingredient_id = p_ingredient));
$$;
revoke all on function public.inventory_refresh_for_ingredient(uuid, uuid) from public, anon, authenticated;

-- The average cost moved (a receipt or a stock-take; an issue keeps it up to rounding).
create or replace function public.inventory_balance_cost_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if round(case when old.qty > 0 then old.value / old.qty end, 2) is distinct from round(case when new.qty > 0 then new.value / new.qty end, 2)
    and new.qty > 0 then
    perform public.inventory_refresh_for_ingredient(new.store_id, new.ingredient_id);
  end if;
  return null;
end;
$$;
revoke all on function public.inventory_balance_cost_changed() from public, anon, authenticated;
create trigger inventory_balances_cost_changed after update on public.inventory_balances
  for each row when (old.qty is distinct from new.qty or old.value is distinct from new.value)
  execute function public.inventory_balance_cost_changed();

-- The reference price is the cost of ingredients never received.
create or replace function public.inventory_reference_cost_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventory_refresh_for_ingredient(new.store_id, new.id);
  return null;
end;
$$;
revoke all on function public.inventory_reference_cost_changed() from public, anon, authenticated;
create trigger inventory_ingredients_reference_cost_changed after update of reference_price_vnd, purchase_factor on public.inventory_ingredients
  for each row when (old.reference_price_vnd is distinct from new.reference_price_vnd or old.purchase_factor is distinct from new.purchase_factor)
  execute function public.inventory_reference_cost_changed();

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------
-- Lines of a recipe for the pages: names, units, and (owner) the cost of each line.
create or replace function public.inventory_recipe_lines_json(p_recipe uuid, p_owner boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb := '[]'::jsonb;
  v_line record;
  v_unit numeric;
  v_source text;
  v_sub record;
begin
  for v_line in
    select l.*, i.name as ingredient_name, i.code, i.base_unit, i.active as ingredient_active,
      p.name as prep_name, p.yield_unit, p.yield_qty
    from public.inventory_recipe_lines l
    left join public.inventory_ingredients i on i.id = l.ingredient_id
    left join public.inventory_recipes p on p.id = l.prep_id
    where l.recipe_id = p_recipe order by l.line_no
  loop
    v_unit := null; v_source := null;
    if p_owner then
      if v_line.ingredient_id is not null then
        select u.cost, u.source into v_unit, v_source from public.inventory_unit_cost(v_line.ingredient_id) u;
      else
        select c.cost, c.missing into v_sub from public.inventory_recipe_cost(v_line.prep_id) c;
        if v_sub.missing = 0 then v_unit := v_sub.cost / v_line.yield_qty; v_source := 'prep'; end if;
      end if;
    end if;
    v_result := v_result || jsonb_build_object(
      'line_no', v_line.line_no, 'ingredient_id', v_line.ingredient_id, 'prep_id', v_line.prep_id,
      'name', coalesce(v_line.ingredient_name, v_line.prep_name), 'code', v_line.code,
      'unit', coalesce(v_line.base_unit, v_line.yield_unit), 'inactive', v_line.ingredient_active is false,
      'quantity', v_line.quantity, 'waste_pct', v_line.waste_pct,
      'unit_cost', case when p_owner then round(v_unit, 4) end, 'cost_source', v_source,
      'cost', case when p_owner and v_unit is not null then round(v_line.quantity * (1 + v_line.waste_pct / 100) * v_unit, 2) end);
  end loop;
  return v_result;
end;
$$;
revoke all on function public.inventory_recipe_lines_json(uuid, boolean) from public, anon, authenticated;

-- The recipes page: every dish of the menu (with its recipe if any) and every prep.
create or replace function public.inventory_recipes_overview(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  return jsonb_build_object(
    'can_see_cost', v_owner,
    'dishes', coalesce((select jsonb_agg(jsonb_build_object(
        'product_id', p.id, 'name', p.name, 'status', p.status, 'category', c.name,
        'price_vnd', p.price_vnd, 'sale_price_vnd', p.sale_price_vnd,
        'recipe_id', r.id, 'version', r.version, 'updated_at', r.updated_at,
        'lines', (select count(*) from public.inventory_recipe_lines l where l.recipe_id = r.id),
        'method', pc.method,
        'recipe_cost', case when v_owner and r.id is not null then rc.cost end,
        'missing', case when r.id is not null then rc.missing end,
        'unit_cost_vnd', case when v_owner then pc.unit_cost_vnd end)
        order by c.sort_order nulls last, c.name nulls last, p.sort_order nulls last, p.name)
      from public.products p
      left join public.categories c on c.id = p.category_id
      left join public.inventory_recipes r on r.product_id = p.id and r.kind = 'dish'
      left join public.product_costs pc on pc.product_id = p.id
      left join lateral public.inventory_recipe_cost(r.id) rc on r.id is not null
      where p.store_id = p_store and p.status <> 'archived'), '[]'::jsonb),
    'preps', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'yield_qty', r.yield_qty, 'yield_unit', r.yield_unit, 'active', r.active,
        'version', r.version, 'updated_at', r.updated_at,
        'lines', (select count(*) from public.inventory_recipe_lines l where l.recipe_id = r.id),
        'used_in', (select count(distinct l.recipe_id) from public.inventory_recipe_lines l where l.prep_id = r.id),
        'batch_cost', case when v_owner then rc.cost end, 'missing', rc.missing)
        order by r.active desc, r.name)
      from public.inventory_recipes r cross join lateral public.inventory_recipe_cost(r.id) rc
      where r.store_id = p_store and r.kind = 'prep'), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_recipes_overview(uuid) from public, anon;
grant execute on function public.inventory_recipes_overview(uuid) to authenticated;

-- One recipe: of a dish (p_product, the recipe may not exist yet) or a prep (p_recipe).
create or replace function public.inventory_recipe(p_store uuid, p_recipe uuid, p_product uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_recipe public.inventory_recipes;
  v_product jsonb;
  v_total numeric;
  v_missing integer;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  if p_product is not null then
    select jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status, 'category', c.name,
      'price_vnd', p.price_vnd, 'sale_price_vnd', p.sale_price_vnd) into v_product
    from public.products p left join public.categories c on c.id = p.category_id
    where p.id = p_product and p.store_id = p_store and p.status <> 'archived';
    if not found then raise exception 'dish not found' using errcode = 'P0002'; end if;
    select * into v_recipe from public.inventory_recipes r where r.product_id = p_product and r.kind = 'dish';
  else
    select * into v_recipe from public.inventory_recipes r where r.id = p_recipe and r.store_id = p_store and r.kind = 'prep';
    if not found then raise exception 'recipe not found' using errcode = 'P0002'; end if;
  end if;
  if v_recipe.id is not null then select c.cost, c.missing into v_total, v_missing from public.inventory_recipe_cost(v_recipe.id) c; end if;

  return jsonb_build_object(
    'can_see_cost', v_owner,
    'product', v_product,
    'costing', case when p_product is not null then (select jsonb_build_object('method', pc.method,
      'unit_cost_vnd', case when v_owner then pc.unit_cost_vnd end) from public.product_costs pc where pc.product_id = p_product) end,
    'recipe', case when v_recipe.id is not null then jsonb_build_object(
      'id', v_recipe.id, 'kind', v_recipe.kind, 'name', v_recipe.name, 'yield_qty', v_recipe.yield_qty, 'yield_unit', v_recipe.yield_unit,
      'active', v_recipe.active, 'version', v_recipe.version, 'note', v_recipe.note, 'updated_at', v_recipe.updated_at,
      'updated_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
        left join public.profiles pr on pr.id = u.id where u.id = v_recipe.updated_by),
      'cost', case when v_owner then v_total end, 'missing', v_missing,
      'lines', public.inventory_recipe_lines_json(v_recipe.id, v_owner)) end,
    'used_in', case when v_recipe.kind = 'prep' then coalesce((select jsonb_agg(jsonb_build_object(
        'recipe_id', r.id, 'kind', r.kind, 'product_id', r.product_id, 'name', coalesce(r.name, p.name)) order by coalesce(r.name, p.name))
      from public.inventory_recipes r left join public.products p on p.id = r.product_id
      where r.id in (select l.recipe_id from public.inventory_recipe_lines l where l.prep_id = v_recipe.id)), '[]'::jsonb) end,
    'versions', case when v_recipe.id is not null then coalesce((select jsonb_agg(jsonb_build_object(
        'version', v.version, 'yield_qty', v.yield_qty, 'yield_unit', v.yield_unit, 'lines', v.lines, 'note', v.note,
        'created_at', v.created_at,
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = v.created_by)) order by v.version desc)
      from (select * from public.inventory_recipe_versions x where x.recipe_id = v_recipe.id order by x.version desc limit 20) v), '[]'::jsonb) end);
end;
$$;
revoke all on function public.inventory_recipe(uuid, uuid, uuid) from public, anon;
grant execute on function public.inventory_recipe(uuid, uuid, uuid) to authenticated;

-- What a recipe line can use: active ingredients and active preps (the owner also gets their unit cost).
create or replace function public.inventory_recipe_options(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  return jsonb_build_object(
    'ingredients', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'name', i.name, 'category', i.category,
        'unit', i.base_unit, 'unit_cost', case when v_owner then round(u.cost, 4) end, 'cost_source', case when v_owner then u.source end)
        order by i.category, i.name)
      from public.inventory_ingredients i cross join lateral public.inventory_unit_cost(i.id) u
      where i.store_id = p_store and i.active), '[]'::jsonb),
    'preps', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'unit', r.yield_unit,
        'unit_cost', case when v_owner and c.missing = 0 then round(c.cost / r.yield_qty, 4) end) order by r.name)
      from public.inventory_recipes r cross join lateral public.inventory_recipe_cost(r.id) c
      where r.store_id = p_store and r.kind = 'prep' and r.active), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_recipe_options(uuid) from public, anon;
grant execute on function public.inventory_recipe_options(uuid) to authenticated;

-- Owner: dishes with their recipe cost against the selling price, and the ingredient costs used.
create or replace function public.inventory_cost_analysis(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.inventory_require_cost(p_store);
  return jsonb_build_object(
    'ingredients', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'name', i.name, 'category', i.category,
        'unit', i.base_unit, 'active', i.active, 'unit_cost', round(u.cost, 4), 'cost_source', u.source,
        'used_in', (select count(distinct l.recipe_id) from public.inventory_recipe_lines l where l.ingredient_id = i.id))
        order by i.category, i.name)
      from public.inventory_ingredients i cross join lateral public.inventory_unit_cost(i.id) u
      where i.store_id = p_store and (i.active or exists (select 1 from public.inventory_recipe_lines l where l.ingredient_id = i.id))), '[]'::jsonb));
end;
$$;
revoke all on function public.inventory_cost_analysis(uuid) from public, anon;
grant execute on function public.inventory_cost_analysis(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Writing
-- ---------------------------------------------------------------------------
-- Saves a recipe: a dish's (p_product; created on first save) or a prep (p_recipe, or a new one with
-- p_key). p_header: {name, yield_qty, yield_unit, note} (name and yield for preps only).
-- p_lines: [{ingredient_id | prep_id, quantity, waste_pct}] in the base / yield unit.
-- p_version: the version the editor started from; another save in between is refused (P0006).
-- A new version is kept only when something changed, so a repeated submit changes nothing.
create or replace function public.inventory_save_recipe(
  p_store uuid, p_recipe uuid, p_product uuid, p_key uuid, p_header jsonb, p_lines jsonb, p_version integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_recipe public.inventory_recipes;
  v_name text := nullif(btrim(coalesce(p_header ->> 'name', '')), '');
  v_unit text := nullif(btrim(coalesce(p_header ->> 'yield_unit', '')), '');
  v_yield numeric;
  v_note text := left(btrim(coalesce(p_header ->> 'note', '')), 500);
  v_line jsonb;
  v_no integer := 0;
  v_ingredient uuid;
  v_prep uuid;
  v_qty numeric;
  v_waste numeric;
  v_snapshot jsonb := '[]'::jsonb;
  v_before jsonb;
  v_changed boolean;
  v_label record;
begin
  perform public.inventory_require(p_store);
  if (p_product is null) = (p_recipe is null and p_key is null) then raise exception 'invalid recipe' using errcode = '22023'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'recipe has no lines' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 100 then raise exception 'too many lines' using errcode = '22023'; end if;

  if p_product is not null then
    if not exists (select 1 from public.products p where p.id = p_product and p.store_id = p_store and p.status <> 'archived') then
      raise exception 'dish not found' using errcode = 'P0002';
    end if;
    insert into public.inventory_recipes (store_id, kind, product_id, note, created_by, updated_by, version)
    values (p_store, 'dish', p_product, v_note, auth.uid(), auth.uid(), 1)
    on conflict (product_id) where kind = 'dish' do nothing;
    select * into v_recipe from public.inventory_recipes r where r.product_id = p_product and r.kind = 'dish' for update;
    v_yield := 1;
    v_unit := 'phần';
  else
    if coalesce(p_header ->> 'yield_qty', '') ~ '^[0-9]+(\.[0-9]{1,3})?$' then v_yield := (p_header ->> 'yield_qty')::numeric; end if;
    if v_name is null or char_length(v_name) not between 2 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
    if v_yield is null or v_yield <= 0 or v_yield > 1000000 or v_unit is null or char_length(v_unit) > 20 then
      raise exception 'invalid yield' using errcode = '22023';
    end if;
    if p_recipe is null then
      select * into v_recipe from public.inventory_recipes r where r.request_key = p_key;
      if found then
        if v_recipe.store_id <> p_store then raise exception 'invalid recipe' using errcode = '22023'; end if;
        return jsonb_build_object('id', v_recipe.id, 'version', v_recipe.version, 'changed', false);
      end if;
      insert into public.inventory_recipes (store_id, kind, name, yield_qty, yield_unit, note, request_key, created_by, updated_by)
      values (p_store, 'prep', v_name, v_yield, v_unit, v_note, p_key, auth.uid(), auth.uid())
      returning * into v_recipe;
      select * into v_recipe from public.inventory_recipes r where r.id = v_recipe.id for update;
    else
      select * into v_recipe from public.inventory_recipes r where r.id = p_recipe and r.store_id = p_store and r.kind = 'prep' for update;
      if not found then raise exception 'recipe not found' using errcode = 'P0002'; end if;
    end if;
  end if;

  -- Another save since the editor opened (a new recipe has no lines yet, so it starts from version 1).
  if p_version is not null and exists (select 1 from public.inventory_recipe_versions v where v.recipe_id = v_recipe.id)
    and p_version <> v_recipe.version then
    raise exception 'recipe changed' using errcode = 'P0006';
  end if;

  v_before := coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'prep_id', l.prep_id,
      'quantity', l.quantity, 'waste_pct', l.waste_pct) order by l.line_no)
    from public.inventory_recipe_lines l where l.recipe_id = v_recipe.id), '[]'::jsonb);

  delete from public.inventory_recipe_lines l where l.recipe_id = v_recipe.id;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_no := v_no + 1;
    v_ingredient := null; v_prep := null;
    if coalesce(v_line ->> 'ingredient_id', '') ~ '^[0-9a-f-]{36}$' then v_ingredient := (v_line ->> 'ingredient_id')::uuid; end if;
    if coalesce(v_line ->> 'prep_id', '') ~ '^[0-9a-f-]{36}$' then v_prep := (v_line ->> 'prep_id')::uuid; end if;
    if (v_ingredient is null) = (v_prep is null) then raise exception 'line %: unknown ingredient', v_no using errcode = '22023'; end if;
    if coalesce(v_line ->> 'quantity', '') !~ '^[0-9]+(\.[0-9]{1,3})?$' then raise exception 'line %: invalid quantity', v_no using errcode = '22023'; end if;
    v_qty := (v_line ->> 'quantity')::numeric;
    if v_qty <= 0 or v_qty > 1000000 then raise exception 'line %: invalid quantity', v_no using errcode = '22023'; end if;
    v_waste := 0;
    if coalesce(v_line ->> 'waste_pct', '') <> '' then
      if (v_line ->> 'waste_pct') !~ '^[0-9]{1,2}(\.[0-9]{1,2})?$' then raise exception 'line %: invalid waste', v_no using errcode = '22023'; end if;
      v_waste := (v_line ->> 'waste_pct')::numeric;
    end if;
    if v_ingredient is not null then
      select i.name, i.base_unit as unit into v_label from public.inventory_ingredients i where i.id = v_ingredient and i.store_id = p_store;
    else
      select r.name, r.yield_unit as unit into v_label from public.inventory_recipes r where r.id = v_prep and r.store_id = p_store and r.kind = 'prep';
    end if;
    if not found then raise exception 'line %: unknown ingredient', v_no using errcode = '22023'; end if;
    if v_prep = v_recipe.id then raise exception 'line %: recipe uses itself', v_no using errcode = '22023'; end if;
    if exists (select 1 from public.inventory_recipe_lines l where l.recipe_id = v_recipe.id
        and (l.ingredient_id = v_ingredient or l.prep_id = v_prep)) then
      raise exception 'line %: duplicate ingredient', v_no using errcode = '22023';
    end if;
    insert into public.inventory_recipe_lines (store_id, recipe_id, line_no, ingredient_id, prep_id, quantity, waste_pct)
    values (p_store, v_recipe.id, v_no, v_ingredient, v_prep, v_qty, v_waste);
    v_snapshot := v_snapshot || jsonb_build_object('ingredient_id', v_ingredient, 'prep_id', v_prep, 'name', v_label.name,
      'unit', v_label.unit, 'quantity', v_qty, 'waste_pct', v_waste);
  end loop;

  -- A prep may not end up inside itself through other preps.
  if v_recipe.kind = 'prep' and exists (
    with recursive below (id) as (
      select l.prep_id from public.inventory_recipe_lines l where l.recipe_id = v_recipe.id and l.prep_id is not null
      union
      select l.prep_id from public.inventory_recipe_lines l join below b on l.recipe_id = b.id where l.prep_id is not null
    ) select 1 from below where id = v_recipe.id
  ) then
    raise exception 'recipe uses itself' using errcode = '22023';
  end if;

  v_changed := v_before is distinct from (select jsonb_agg(x.value - 'name' - 'unit' order by x.no) from jsonb_array_elements(v_snapshot) with ordinality x(value, no))
    or v_recipe.yield_qty is distinct from v_yield or v_recipe.yield_unit is distinct from v_unit
    or v_recipe.note is distinct from v_note or v_recipe.name is distinct from coalesce(v_name, v_recipe.name)
    or not exists (select 1 from public.inventory_recipe_versions v where v.recipe_id = v_recipe.id);
  if v_changed then
    if exists (select 1 from public.inventory_recipe_versions v where v.recipe_id = v_recipe.id) then
      v_recipe.version := v_recipe.version + 1;
    end if;
    update public.inventory_recipes r set
      name = case when r.kind = 'prep' then v_name else r.name end, yield_qty = v_yield, yield_unit = v_unit,
      note = v_note, version = v_recipe.version, updated_by = auth.uid()
    where r.id = v_recipe.id;
    insert into public.inventory_recipe_versions (store_id, recipe_id, version, yield_qty, yield_unit, lines, note, created_by)
    values (p_store, v_recipe.id, v_recipe.version, v_yield, v_unit, v_snapshot, v_note, auth.uid());
    perform public.inventory_refresh_dish_costs(p_store, array[v_recipe.id]);
  end if;
  return jsonb_build_object('id', v_recipe.id, 'version', v_recipe.version, 'changed', v_changed);
end;
$$;
revoke all on function public.inventory_save_recipe(uuid, uuid, uuid, uuid, jsonb, jsonb, integer) from public, anon;
grant execute on function public.inventory_save_recipe(uuid, uuid, uuid, uuid, jsonb, jsonb, integer) to authenticated;

-- Stops or resumes offering a prep in recipe lines (recipes that use it keep it).
create or replace function public.inventory_set_prep_active(p_store uuid, p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventory_require(p_store);
  update public.inventory_recipes r set active = p_active, updated_by = auth.uid()
  where r.id = p_id and r.store_id = p_store and r.kind = 'prep';
  if not found then raise exception 'recipe not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.inventory_set_prep_active(uuid, uuid, boolean) from public, anon;
grant execute on function public.inventory_set_prep_active(uuid, uuid, boolean) to authenticated;

-- Deletes a recipe. A prep used in another recipe is refused (23503). A dish on recipe costing goes
-- back to its typed cost (the last computed one), so its profit is not left without a cost.
create or replace function public.inventory_delete_recipe(p_store uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_recipe public.inventory_recipes;
begin
  perform public.inventory_require(p_store);
  select * into v_recipe from public.inventory_recipes r where r.id = p_id and r.store_id = p_store for update;
  if not found then raise exception 'recipe not found' using errcode = 'P0002'; end if;
  if v_recipe.kind = 'dish' then
    update public.product_costs pc set method = 'direct', updated_by = auth.uid()
    where pc.product_id = v_recipe.product_id and pc.method = 'recipe';
  end if;
  delete from public.inventory_recipes r where r.id = p_id;
end;
$$;
revoke all on function public.inventory_delete_recipe(uuid, uuid) from public, anon;
grant execute on function public.inventory_delete_recipe(uuid, uuid) to authenticated;

-- Owner: the dish's cost in the finance reports comes from its recipe ('recipe') or is typed ('direct').
-- Switching to the recipe needs a recipe whose every line has a price; the cost is written at once.
create or replace function public.inventory_set_dish_costing(p_store uuid, p_product uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_recipe uuid;
  v_cost record;
  v_new bigint;
begin
  perform public.inventory_require_cost(p_store);
  if p_method not in ('recipe', 'direct') then raise exception 'invalid method' using errcode = '22023'; end if;
  if not exists (select 1 from public.products p where p.id = p_product and p.store_id = p_store) then
    raise exception 'dish not found' using errcode = 'P0002';
  end if;
  if p_method = 'direct' then
    update public.product_costs pc set method = 'direct', updated_by = auth.uid() where pc.product_id = p_product and pc.store_id = p_store;
    return jsonb_build_object('method', 'direct');
  end if;
  select r.id into v_recipe from public.inventory_recipes r where r.product_id = p_product and r.kind = 'dish';
  if v_recipe is null then raise exception 'recipe has no lines' using errcode = '22023'; end if;
  select * into v_cost from public.inventory_recipe_cost(v_recipe);
  if v_cost.missing > 0 then raise exception 'recipe has lines without price' using errcode = '22023'; end if;
  v_new := least(round(v_cost.cost), 100000000)::bigint;
  perform set_config('growdesk.cost_source', 'recipe', true);
  insert into public.product_costs (product_id, store_id, unit_cost_vnd, method, updated_by)
  values (p_product, p_store, v_new, 'recipe', auth.uid())
  on conflict (product_id) do update set unit_cost_vnd = excluded.unit_cost_vnd, method = 'recipe', updated_by = excluded.updated_by;
  perform set_config('growdesk.cost_source', '', true);
  return jsonb_build_object('method', 'recipe', 'unit_cost_vnd', v_new);
end;
$$;
revoke all on function public.inventory_set_dish_costing(uuid, uuid, text) from public, anon;
grant execute on function public.inventory_set_dish_costing(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Finance: typing a cost makes the dish "direct"; the cost page shows how each cost is kept.
-- Same as 202612230001 apart from the method.
-- ---------------------------------------------------------------------------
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
      insert into public.product_costs (product_id, store_id, unit_cost_vnd, method, updated_by)
      values (v_product, p_store, v_cost, 'direct', auth.uid())
      on conflict (product_id) do update set unit_cost_vnd = excluded.unit_cost_vnd, method = 'direct', updated_by = excluded.updated_by
      where public.product_costs.unit_cost_vnd is distinct from excluded.unit_cost_vnd or public.product_costs.method <> 'direct';
    end if;
    get diagnostics v_count = row_count;
    v_changed := v_changed + v_count;
  end loop;
  return v_changed;
end;
$$;
revoke all on function public.finance_set_product_costs(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finance_set_product_costs(uuid, jsonb) to authenticated;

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
        'unit_cost_vnd', pc.unit_cost_vnd, 'cost_updated_at', pc.updated_at, 'method', coalesce(pc.method, 'direct'),
        'has_recipe', exists (select 1 from public.inventory_recipes r where r.product_id = p.id and r.kind = 'dish'))
        order by c.sort_order nulls last, c.name nulls last, p.sort_order nulls last, p.name)
      from public.products p
      left join public.categories c on c.id = p.category_id
      left join public.product_costs pc on pc.product_id = p.id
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

-- ---------------------------------------------------------------------------
-- Audit (data_change_log) and the owner's change log: recipes join group "inventory".
-- ---------------------------------------------------------------------------
drop trigger if exists audit_data_change on public.inventory_recipes;
create trigger audit_data_change after insert or update or delete on public.inventory_recipes
  for each row execute function public.audit_data_change('id', 'request_key,updated_by');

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
    'inventory_recipes'];
  tables text[] := case p_group
    when 'bank' then array['store_payment_methods']
    when 'menu' then array['products', 'product_options', 'product_option_groups']
    when 'store' then array['stores']
    when 'staff' then array['store_members', 'store_staff_invitations']
    when 'promotions' then array['store_promotions']
    when 'finance' then array['product_costs', 'store_expenses', 'order_adjustments']
    when 'inventory' then array['inventory_ingredients', 'inventory_suppliers', 'inventory_receipts', 'inventory_issues', 'inventory_counts',
      'inventory_warehouses', 'inventory_recipes']
    else store_tables
  end;
  hidden constant text[] := array['id', 'store_id', 'user_id', 'invited_by', 'created_by', 'billing_owner_id', 'granted_by', 'group_id', 'product_id',
    'order_id', 'receipt_path', 'updated_by', 'warehouse_id', 'supplier_id', 'image_path', 'confirmed_by'];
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
