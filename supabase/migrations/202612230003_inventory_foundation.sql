-- Ingredient inventory, phase 1 (decided 2026-12-23): ingredients with a base unit and one purchase
-- unit, suppliers, stock receipts (lots, expiry, moving weighted average cost), stock issues,
-- stock-takes and an immutable stock ledger. One default warehouse per store for now; the tables
-- carry warehouse_id so more warehouses and transfers can come later (phase 3).
--
-- Access: permission inventory.manage (owner, manager, kitchen) on a plan with the "inventory"
-- feature (Gói Nâng cao). Average cost, stock value, price history and the money side of issues,
-- stock-takes and the ledger are shown to the owner only; receipts show the prices typed from the
-- supplier's invoice to whoever enters them. The browser has no table access: every read and write
-- goes through the functions below, which take the store id from the caller and check it again.
--
-- Not done here: recipes (phase 2), deducting stock for orders and reserved stock (phase 3). The
-- order flow is not touched. Stock receipts are not operating expenses: their value stays in stock.
begin;

-- ---------------------------------------------------------------------------
-- Plan feature "inventory" and permission "inventory.manage"
-- ---------------------------------------------------------------------------
alter table public.service_plans drop constraint service_plans_features_check;
alter table public.service_plans add constraint service_plans_features_check
  check (features <@ array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import', 'finance', 'inventory']::text[]);

CREATE OR REPLACE FUNCTION public.store_plan_features(target_store uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when public.is_platform_admin() then array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import', 'finance', 'inventory']::text[]
    when not exists (select 1 from public.stores s where s.id = target_store and public.has_store_role(s.id)) then '{}'::text[]
    when (select s.billing_owner_id from public.stores s where s.id = target_store) is null
      then array['promotions', 'custom_domains', 'appearance', 'cash_shifts', 'customers', 'ai_menu_import', 'finance', 'inventory']::text[]
    else coalesce((
      select sp.features from public.service_plans sp
      where sp.code = public.merchant_current_plan((select s.billing_owner_id from public.stores s where s.id = target_store))
    ), '{}'::text[])
  end;
$function$;

update public.service_plans
set features = array(select distinct f from unnest(features || array['inventory']) f order by f)
where code = 'plus';

update public.service_plans
set highlights = highlights || array['Quản lý kho nguyên liệu, nhập xuất và kiểm kê']
where code = 'plus' and not ('Quản lý kho nguyên liệu, nhập xuất và kiểm kê' = any (highlights));

-- Same lists as 202612060002 plus inventory.manage for the owner, the manager and the kitchen.
create or replace function public.store_role_permissions(p_role text)
returns text[] language sql immutable set search_path = '' as $$
  select case p_role
    when 'owner' then array['orders.process', 'orders.kitchen', 'orders.handover', 'orders.deliver', 'payments.collect', 'menu.manage', 'marketing.manage', 'reports.view', 'store.settings', 'inventory.manage']
    when 'manager' then array['orders.process', 'orders.kitchen', 'orders.handover', 'orders.deliver', 'payments.collect', 'menu.manage', 'marketing.manage', 'reports.view', 'store.settings', 'inventory.manage']
    when 'cashier' then array['orders.process', 'orders.kitchen', 'orders.handover', 'orders.deliver', 'payments.collect', 'reports.view']
    when 'waiter' then array['orders.process', 'orders.handover']
    when 'kitchen' then array['orders.kitchen', 'inventory.manage']
    when 'shipper' then array['orders.deliver']
    else array[]::text[]
  end;
$$;

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create or replace function public.inventory_can_use(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_store is not null
    and public.has_store_permission(p_store, 'inventory.manage')
    and public.merchant_plan_has_feature(p_store, 'inventory');
$$;
revoke all on function public.inventory_can_use(uuid) from public, anon;
grant execute on function public.inventory_can_use(uuid) to authenticated;

-- Average cost, stock value and price history: the owner only.
create or replace function public.inventory_can_see_cost(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.inventory_can_use(p_store)
    and public.has_store_role(p_store, array['owner']::public.store_member_role[]);
$$;
revoke all on function public.inventory_can_see_cost(uuid) from public, anon;
grant execute on function public.inventory_can_see_cost(uuid) to authenticated;

create or replace function public.inventory_require(p_store uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.inventory_can_use(p_store) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.inventory_require(uuid) from public, anon, authenticated;

create or replace function public.inventory_require_cost(p_store uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.inventory_can_see_cost(p_store) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.inventory_require_cost(uuid) from public, anon, authenticated;

-- A document day: from 2020 to tomorrow (Vietnam time), so a late-night entry is not refused.
create or replace function public.inventory_check_day(p_day date)
returns void language plpgsql stable set search_path = '' as $$
begin
  if p_day is null or p_day < date '2020-01-01' or p_day > public.finance_business_date(now()) + 1 then
    raise exception 'invalid date' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.inventory_check_day(date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.inventory_warehouses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);
create unique index inventory_warehouses_default_idx on public.inventory_warehouses (store_id) where is_default;

create table public.inventory_ingredients (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9._-]{0,29}$'),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  category text not null default '' check (char_length(category) <= 60),
  image_path text unique,
  -- Stock is counted in the base unit (g, ml, cái…); one purchase unit converts to purchase_factor of it.
  base_unit text not null check (char_length(btrim(base_unit)) between 1 and 20),
  purchase_unit text check (purchase_unit is null or char_length(btrim(purchase_unit)) between 1 and 20),
  purchase_factor numeric(18, 6) check (purchase_factor is null or (purchase_factor > 0 and purchase_factor <= 1000000)),
  -- Latest purchase price per purchase unit (per base unit without one), set by receipts or by hand.
  reference_price_vnd bigint check (reference_price_vnd is null or reference_price_vnd between 0 and 10000000000),
  min_stock numeric(18, 3) not null default 0 check (min_stock >= 0 and min_stock <= 1000000000),
  active boolean not null default true,
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, code),
  check ((purchase_unit is null) = (purchase_factor is null))
);
create unique index inventory_ingredients_name_idx on public.inventory_ingredients (store_id, lower(btrim(name)));
create index inventory_ingredients_list_idx on public.inventory_ingredients (store_id, active, category, name);

create table public.inventory_price_history (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  ingredient_id uuid not null,
  old_price_vnd bigint,
  new_price_vnd bigint,
  source text not null check (source in ('manual', 'receipt')),
  receipt_id uuid,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id) on delete cascade
);
create index inventory_price_history_idx on public.inventory_price_history (ingredient_id, changed_at desc);

create table public.inventory_suppliers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phone text not null default '' check (phone = '' or phone ~ '^[0-9+() .-]{6,20}$'),
  address text not null default '' check (char_length(address) <= 250),
  contact_name text not null default '' check (char_length(contact_name) <= 80),
  note text not null default '' check (char_length(note) <= 500),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id)
);
create unique index inventory_suppliers_name_idx on public.inventory_suppliers (store_id, lower(btrim(name)));

-- Running document numbers per store: PN0001 (receipts), PX0001 (issues), KK0001 (counts), NL0001 (ingredients).
create table public.inventory_counters (
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (kind in ('ingredient', 'receipt', 'issue', 'count')),
  last_value integer not null default 0,
  primary key (store_id, kind)
);

create table public.inventory_receipts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null,
  code text not null,
  supplier_id uuid,
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'cancelled')),
  received_on date not null,
  shipping_fee_vnd bigint not null default 0 check (shipping_fee_vnd between 0 and 1000000000),
  note text not null default '' check (char_length(note) <= 500),
  total_vnd numeric(18, 2),
  request_key uuid not null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  confirmed_by uuid references auth.users(id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, code),
  unique (store_id, request_key),
  foreign key (warehouse_id, store_id) references public.inventory_warehouses(id, store_id),
  foreign key (supplier_id, store_id) references public.inventory_suppliers(id, store_id),
  check ((status = 'confirmed') = (confirmed_at is not null))
);
create index inventory_receipts_list_idx on public.inventory_receipts (store_id, received_on desc, created_at desc);
create index inventory_receipts_supplier_idx on public.inventory_receipts (supplier_id, received_on desc) where supplier_id is not null;

create table public.inventory_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  receipt_id uuid not null,
  line_no integer not null check (line_no between 1 and 200),
  ingredient_id uuid not null,
  unit text not null check (unit in ('base', 'purchase')),
  factor numeric(18, 6) not null check (factor > 0),
  quantity numeric(18, 3) not null check (quantity > 0 and quantity <= 1000000000),
  base_quantity numeric(18, 3) not null check (base_quantity > 0),
  unit_price_vnd bigint not null check (unit_price_vnd between 0 and 10000000000),
  amount_vnd numeric(18, 2) not null check (amount_vnd >= 0),
  shipping_vnd numeric(18, 2),
  expiry_date date,
  unique (receipt_id, line_no),
  foreign key (receipt_id, store_id) references public.inventory_receipts(id, store_id) on delete cascade,
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id)
);
create index inventory_receipt_lines_ingredient_idx on public.inventory_receipt_lines (ingredient_id);

create table public.inventory_issues (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null,
  code text not null,
  kind text not null check (kind in ('internal_use', 'disposal', 'spoiled', 'production')),
  reason text not null check (char_length(btrim(reason)) between 3 and 250),
  issued_on date not null,
  total_value numeric(18, 4) not null default 0,
  request_key uuid not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, code),
  unique (store_id, request_key),
  foreign key (warehouse_id, store_id) references public.inventory_warehouses(id, store_id)
);
create index inventory_issues_list_idx on public.inventory_issues (store_id, issued_on desc, created_at desc);

create table public.inventory_issue_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  issue_id uuid not null,
  line_no integer not null check (line_no between 1 and 200),
  ingredient_id uuid not null,
  unit text not null check (unit in ('base', 'purchase')),
  factor numeric(18, 6) not null check (factor > 0),
  quantity numeric(18, 3) not null check (quantity > 0 and quantity <= 1000000000),
  base_quantity numeric(18, 3) not null check (base_quantity > 0),
  unit_cost numeric(18, 4) not null default 0,
  value numeric(18, 4) not null default 0,
  unique (issue_id, line_no),
  foreign key (issue_id, store_id) references public.inventory_issues(id, store_id) on delete cascade,
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id)
);
create index inventory_issue_lines_ingredient_idx on public.inventory_issue_lines (ingredient_id);

create table public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null,
  code text not null,
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'cancelled')),
  counted_on date not null,
  category text,
  note text not null default '' check (char_length(note) <= 500),
  request_key uuid not null,
  created_by uuid references auth.users(id) on delete set null,
  confirmed_by uuid references auth.users(id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  unique (store_id, code),
  unique (store_id, request_key),
  foreign key (warehouse_id, store_id) references public.inventory_warehouses(id, store_id),
  check ((status = 'confirmed') = (confirmed_at is not null))
);
create index inventory_counts_list_idx on public.inventory_counts (store_id, created_at desc);

create table public.inventory_count_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  count_id uuid not null,
  ingredient_id uuid not null,
  counted_qty numeric(18, 3) check (counted_qty is null or (counted_qty >= 0 and counted_qty <= 1000000000)),
  -- Filled when the count is confirmed: the system quantity then, the difference and its value.
  system_qty numeric(18, 3),
  diff_qty numeric(18, 3),
  unit_cost numeric(18, 4),
  diff_value numeric(18, 4),
  unique (count_id, ingredient_id),
  foreign key (count_id, store_id) references public.inventory_counts(id, store_id) on delete cascade,
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id)
);

-- Lots: what each receipt brought in and what is left of it (issues take the nearest expiry first).
create table public.inventory_lots (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null,
  ingredient_id uuid not null,
  source_kind text not null check (source_kind in ('receipt', 'count')),
  source_line_id uuid not null unique,
  received_on date not null,
  expiry_date date,
  qty_received numeric(18, 3) not null check (qty_received > 0),
  qty_remaining numeric(18, 3) not null check (qty_remaining >= 0),
  unit_cost numeric(18, 4) not null,
  created_at timestamptz not null default now(),
  foreign key (warehouse_id, store_id) references public.inventory_warehouses(id, store_id),
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id),
  check (qty_remaining <= qty_received)
);
create index inventory_lots_open_idx on public.inventory_lots (warehouse_id, ingredient_id, expiry_date nulls last, received_on)
  where qty_remaining > 0;
create index inventory_lots_expiry_idx on public.inventory_lots (store_id, expiry_date) where qty_remaining > 0 and expiry_date is not null;

-- The stock ledger. Never updated: a correction is a new document (issue or stock-take). Clients
-- have no table access at all; deletes only happen when the store itself is deleted (cascade).
create table public.inventory_transactions (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null,
  ingredient_id uuid not null,
  kind text not null check (kind in ('receipt', 'issue', 'count')),
  source_id uuid not null,
  source_line_id uuid not null,
  occurred_on date not null,
  qty_delta numeric(18, 3) not null check (qty_delta <> 0),
  value_delta numeric(18, 4) not null,
  unit_cost numeric(18, 4) not null,
  qty_after numeric(18, 3) not null,
  value_after numeric(18, 4) not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  -- A document line is posted once, whatever happens to its request.
  unique (kind, source_line_id),
  foreign key (warehouse_id, store_id) references public.inventory_warehouses(id, store_id),
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id)
);
create index inventory_transactions_store_idx on public.inventory_transactions (store_id, occurred_on desc, id desc);
create index inventory_transactions_ingredient_idx on public.inventory_transactions (ingredient_id, id desc);

-- Current stock per warehouse and ingredient, kept by inventory_post() in the same transaction as the
-- ledger row; inventory_reconcile() checks it against the ledger and the lots.
create table public.inventory_balances (
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null,
  ingredient_id uuid not null,
  qty numeric(18, 3) not null default 0 check (qty >= 0),
  value numeric(18, 4) not null default 0 check (value >= 0),
  updated_at timestamptz not null default now(),
  primary key (warehouse_id, ingredient_id),
  foreign key (warehouse_id, store_id) references public.inventory_warehouses(id, store_id),
  foreign key (ingredient_id, store_id) references public.inventory_ingredients(id, store_id) on delete cascade
);
create index inventory_balances_store_idx on public.inventory_balances (store_id, ingredient_id);

-- No direct access: functions only.
alter table public.inventory_warehouses enable row level security;
alter table public.inventory_ingredients enable row level security;
alter table public.inventory_price_history enable row level security;
alter table public.inventory_suppliers enable row level security;
alter table public.inventory_counters enable row level security;
alter table public.inventory_receipts enable row level security;
alter table public.inventory_receipt_lines enable row level security;
alter table public.inventory_issues enable row level security;
alter table public.inventory_issue_lines enable row level security;
alter table public.inventory_counts enable row level security;
alter table public.inventory_count_lines enable row level security;
alter table public.inventory_lots enable row level security;
alter table public.inventory_transactions enable row level security;
alter table public.inventory_balances enable row level security;
revoke all on public.inventory_warehouses, public.inventory_ingredients, public.inventory_price_history,
  public.inventory_suppliers, public.inventory_counters, public.inventory_receipts, public.inventory_receipt_lines,
  public.inventory_issues, public.inventory_issue_lines, public.inventory_counts, public.inventory_count_lines,
  public.inventory_lots, public.inventory_transactions, public.inventory_balances from public, anon, authenticated;

create trigger inventory_warehouses_set_updated_at before update on public.inventory_warehouses
  for each row execute function public.set_updated_at();
create trigger inventory_ingredients_set_updated_at before update on public.inventory_ingredients
  for each row execute function public.set_updated_at();
create trigger inventory_suppliers_set_updated_at before update on public.inventory_suppliers
  for each row execute function public.set_updated_at();
create trigger inventory_receipts_set_updated_at before update on public.inventory_receipts
  for each row execute function public.set_updated_at();
create trigger inventory_counts_set_updated_at before update on public.inventory_counts
  for each row execute function public.set_updated_at();

create or replace function public.inventory_ledger_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'stock ledger rows cannot be changed' using errcode = '42501';
end;
$$;
revoke all on function public.inventory_ledger_immutable() from public, anon, authenticated;
create trigger inventory_transactions_immutable before update on public.inventory_transactions
  for each row execute function public.inventory_ledger_immutable();

-- Lines of a confirmed or cancelled document are frozen too.
create or replace function public.inventory_document_frozen()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_status text;
begin
  if tg_table_name = 'inventory_receipt_lines' then
    select r.status into v_status from public.inventory_receipts r where r.id = coalesce(new.receipt_id, old.receipt_id);
  else
    select c.status into v_status from public.inventory_counts c where c.id = coalesce(new.count_id, old.count_id);
  end if;
  -- The header is gone (store deleted): let the cascade through.
  if v_status is null then return coalesce(new, old); end if;
  if v_status <> 'draft' and current_setting('growdesk.inventory_posting', true) is distinct from 'on' then
    raise exception 'document is closed' using errcode = '55000';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function public.inventory_document_frozen() from public, anon, authenticated;
create trigger inventory_receipt_lines_frozen before insert or update or delete on public.inventory_receipt_lines
  for each row execute function public.inventory_document_frozen();
create trigger inventory_count_lines_frozen before insert or update or delete on public.inventory_count_lines
  for each row execute function public.inventory_document_frozen();

-- Price history: every change of the reference price, marked as from a receipt when posting.
create or replace function public.record_inventory_price_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.reference_price_vnd is null then return new; end if;
  if tg_op = 'UPDATE' and new.reference_price_vnd is not distinct from old.reference_price_vnd then return new; end if;
  insert into public.inventory_price_history (store_id, ingredient_id, old_price_vnd, new_price_vnd, source, receipt_id, changed_by)
  values (new.store_id, new.id, case when tg_op = 'UPDATE' then old.reference_price_vnd end, new.reference_price_vnd,
    case when nullif(current_setting('growdesk.inventory_receipt', true), '') is null then 'manual' else 'receipt' end,
    nullif(current_setting('growdesk.inventory_receipt', true), '')::uuid, auth.uid());
  return new;
end;
$$;
revoke all on function public.record_inventory_price_change() from public, anon, authenticated;
create trigger inventory_ingredients_price_history after insert or update of reference_price_vnd on public.inventory_ingredients
  for each row execute function public.record_inventory_price_change();

-- ---------------------------------------------------------------------------
-- Internal helpers (no grants)
-- ---------------------------------------------------------------------------
create or replace function public.inventory_default_warehouse(p_store uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select w.id into v_id from public.inventory_warehouses w where w.store_id = p_store and w.is_default;
  if v_id is null then
    insert into public.inventory_warehouses (store_id, name, is_default) values (p_store, 'Kho chính', true)
    on conflict (store_id) where is_default do nothing
    returning id into v_id;
    if v_id is null then
      select w.id into v_id from public.inventory_warehouses w where w.store_id = p_store and w.is_default;
    end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.inventory_default_warehouse(uuid) from public, anon, authenticated;

create or replace function public.inventory_next_code(p_store uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_last integer;
begin
  insert into public.inventory_counters as c (store_id, kind, last_value) values (p_store, p_kind, 1)
  on conflict (store_id, kind) do update set last_value = c.last_value + 1
  returning c.last_value into v_last;
  return (case p_kind when 'ingredient' then 'NL' when 'receipt' then 'PN' when 'issue' then 'PX' else 'KK' end)
    || lpad(v_last::text, 4, '0');
end;
$$;
revoke all on function public.inventory_next_code(uuid, text) from public, anon, authenticated;

/*
 * Posts one stock movement: a ledger row, the new balance and the lots, in the caller's transaction.
 *   p_qty > 0: stock in, worth p_value (receipt line value with its share of shipping, or a count gain);
 *              a lot is opened for it.
 *   p_qty < 0: stock out at the moving average cost; refused when the warehouse holds less. Lots are
 *              used nearest expiry first. Taking the whole stock takes its whole value (no rounding rest).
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

  if p_qty > 0 then
    v_delta := round(greatest(coalesce(p_value, 0), 0), 4);
    v_cost := round(v_delta / p_qty, 4);
  else
    if v_qty < -p_qty then
      select i.name into v_name from public.inventory_ingredients i where i.id = p_ingredient;
      raise exception 'insufficient stock: %', v_name using errcode = 'P0004',
        detail = json_build_object('ingredient', p_ingredient, 'available', v_qty, 'requested', -p_qty)::text;
    end if;
    v_cost := case when v_qty > 0 then round(v_value / v_qty, 4) else 0 end;
    v_delta := case when -p_qty = v_qty then -v_value else -least(round(-p_qty * v_value / nullif(v_qty, 0), 4), v_value) end;
  end if;

  insert into public.inventory_transactions (store_id, warehouse_id, ingredient_id, kind, source_id, source_line_id, occurred_on,
    qty_delta, value_delta, unit_cost, qty_after, value_after, created_by)
  values (p_store, p_warehouse, p_ingredient, p_kind, p_source, p_line, p_on,
    p_qty, coalesce(v_delta, 0), v_cost, v_qty + p_qty, v_value + coalesce(v_delta, 0), auth.uid());

  update public.inventory_balances b set qty = v_qty + p_qty, value = v_value + coalesce(v_delta, 0), updated_at = now()
  where b.warehouse_id = p_warehouse and b.ingredient_id = p_ingredient;

  if p_qty > 0 then
    insert into public.inventory_lots (store_id, warehouse_id, ingredient_id, source_kind, source_line_id, received_on, expiry_date,
      qty_received, qty_remaining, unit_cost)
    values (p_store, p_warehouse, p_ingredient, case when p_kind = 'receipt' then 'receipt' else 'count' end, p_line, p_on, p_expiry,
      p_qty, p_qty, v_cost);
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

-- Parses document lines: [{ingredient_id, unit: base|purchase, quantity, unit_price?, expiry_date?}].
create or replace function public.inventory_read_lines(p_store uuid, p_lines jsonb, p_with_price boolean)
returns table (line_no integer, ingredient_id uuid, unit text, factor numeric, quantity numeric, base_quantity numeric,
  unit_price bigint, expiry_date date)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_no integer := 0;
  v_ingredient record;
  v_qty numeric;
  v_unit text;
  v_price numeric;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 200 then
    raise exception 'invalid lines' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_lines) loop
    v_no := v_no + 1;
    if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'ingredient_id', '') !~* '^[0-9a-f-]{36}$'
      or coalesce(v_item ->> 'quantity', '') !~ '^[0-9]+(\.[0-9]{1,3})?$' then
      raise exception 'invalid line %', v_no using errcode = '22023';
    end if;
    select i.id, i.active, i.purchase_factor into v_ingredient from public.inventory_ingredients i
    where i.id = (v_item ->> 'ingredient_id')::uuid and i.store_id = p_store;
    if not found then raise exception 'unknown ingredient on line %', v_no using errcode = '22023'; end if;
    if not v_ingredient.active then raise exception 'inactive ingredient on line %', v_no using errcode = '22023'; end if;
    v_unit := coalesce(v_item ->> 'unit', 'base');
    if v_unit not in ('base', 'purchase') or (v_unit = 'purchase' and v_ingredient.purchase_factor is null) then
      raise exception 'invalid unit on line %', v_no using errcode = '22023';
    end if;
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty <= 0 or v_qty > 1000000000 then raise exception 'invalid quantity on line %', v_no using errcode = '22023'; end if;
    v_price := null;
    if p_with_price then
      if coalesce(v_item ->> 'unit_price', '') !~ '^[0-9]{1,11}$' then
        raise exception 'invalid price on line %', v_no using errcode = '22023';
      end if;
      v_price := (v_item ->> 'unit_price')::numeric;
      if v_price > 10000000000 then raise exception 'invalid price on line %', v_no using errcode = '22023'; end if;
    end if;
    line_no := v_no;
    ingredient_id := v_ingredient.id;
    unit := v_unit;
    factor := case when v_unit = 'purchase' then v_ingredient.purchase_factor else 1 end;
    quantity := v_qty;
    base_quantity := round(v_qty * factor, 3);
    if base_quantity <= 0 then raise exception 'invalid quantity on line %', v_no using errcode = '22023'; end if;
    unit_price := v_price::bigint;
    expiry_date := case when coalesce(v_item ->> 'expiry_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (v_item ->> 'expiry_date')::date end;
    return next;
  end loop;
end;
$$;
revoke all on function public.inventory_read_lines(uuid, jsonb, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Ingredients
-- ---------------------------------------------------------------------------
create or replace function public.inventory_clean_code(p_code text)
returns text language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(btrim(coalesce(p_code, '')), '\s+', '', 'g')), '');
$$;
revoke all on function public.inventory_clean_code(text) from public, anon, authenticated;

/*
 * Creates (p_id null) or updates an ingredient. p_data: code (empty = next NLxxxx), name, category,
 * base_unit, purchase_unit, purchase_factor, reference_price (owner only; ignored for staff), min_stock,
 * note, image_path. Returns {id, old_image}: the server removes the old image file.
 * The base unit cannot change once stock has moved, nor the purchase factor (documents keep theirs).
 */
create or replace function public.inventory_save_ingredient(p_store uuid, p_id uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_row public.inventory_ingredients;
  v_code text := public.inventory_clean_code(p_data ->> 'code');
  v_name text := btrim(coalesce(p_data ->> 'name', ''));
  v_base text := btrim(coalesce(p_data ->> 'base_unit', ''));
  v_purchase text := nullif(btrim(coalesce(p_data ->> 'purchase_unit', '')), '');
  v_factor numeric;
  v_price bigint;
  v_min numeric;
  v_image text := nullif(btrim(coalesce(p_data ->> 'image_path', '')), '');
  v_old_image text;
  v_moved boolean;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  if coalesce(p_data ->> 'purchase_factor', '') ~ '^[0-9]+(\.[0-9]{1,6})?$' then v_factor := (p_data ->> 'purchase_factor')::numeric; end if;
  if coalesce(p_data ->> 'reference_price', '') ~ '^[0-9]{1,11}$' then v_price := (p_data ->> 'reference_price')::bigint; end if;
  if coalesce(p_data ->> 'min_stock', '') ~ '^[0-9]+(\.[0-9]{1,3})?$' then v_min := (p_data ->> 'min_stock')::numeric; else v_min := 0; end if;
  if (v_purchase is null) <> (v_factor is null) or (v_factor is not null and v_factor <= 0) then
    raise exception 'invalid purchase unit' using errcode = '22023';
  end if;
  if v_image is not null and (v_image !~ ('^' || p_store::text || '/[0-9a-f-]{36}\.(webp|jpg|png)$')
    or not exists (select 1 from storage.objects o where o.bucket_id = 'store-ingredient-images' and o.name = v_image)) then
    raise exception 'invalid image' using errcode = '22023';
  end if;

  if p_id is null then
    if v_code is null then
      loop
        v_code := public.inventory_next_code(p_store, 'ingredient');
        exit when not exists (select 1 from public.inventory_ingredients i where i.store_id = p_store and i.code = v_code);
      end loop;
    end if;
    insert into public.inventory_ingredients (store_id, code, name, category, base_unit, purchase_unit, purchase_factor,
      reference_price_vnd, min_stock, note, image_path, created_by, updated_by)
    values (p_store, v_code, v_name, btrim(coalesce(p_data ->> 'category', '')), v_base, v_purchase, v_factor,
      case when v_owner then v_price end, v_min, btrim(coalesce(p_data ->> 'note', '')), v_image, auth.uid(), auth.uid())
    returning * into v_row;
    perform public.inventory_default_warehouse(p_store);
    return jsonb_build_object('id', v_row.id, 'old_image', null);
  end if;

  select * into v_row from public.inventory_ingredients i where i.id = p_id and i.store_id = p_store for update;
  if not found then raise exception 'ingredient not found' using errcode = 'P0002'; end if;
  v_moved := exists (select 1 from public.inventory_transactions t where t.ingredient_id = p_id)
    or exists (select 1 from public.inventory_receipt_lines l where l.ingredient_id = p_id);
  if v_moved and (v_base <> v_row.base_unit) then
    raise exception 'base unit is locked' using errcode = '55000';
  end if;
  v_old_image := case when v_row.image_path is distinct from v_image then v_row.image_path end;
  update public.inventory_ingredients i set
    code = coalesce(v_code, i.code), name = v_name, category = btrim(coalesce(p_data ->> 'category', '')),
    base_unit = v_base, purchase_unit = v_purchase, purchase_factor = v_factor,
    reference_price_vnd = case when v_owner then v_price else i.reference_price_vnd end,
    min_stock = v_min, note = btrim(coalesce(p_data ->> 'note', '')), image_path = v_image, updated_by = auth.uid()
  where i.id = p_id;
  return jsonb_build_object('id', p_id, 'old_image', v_old_image);
end;
$$;
revoke all on function public.inventory_save_ingredient(uuid, uuid, jsonb) from public, anon;
grant execute on function public.inventory_save_ingredient(uuid, uuid, jsonb) to authenticated;

create or replace function public.inventory_set_ingredient_active(p_store uuid, p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventory_require(p_store);
  update public.inventory_ingredients i set active = coalesce(p_active, true), updated_by = auth.uid()
  where i.id = p_id and i.store_id = p_store;
  if not found then raise exception 'ingredient not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.inventory_set_ingredient_active(uuid, uuid, boolean) from public, anon;
grant execute on function public.inventory_set_ingredient_active(uuid, uuid, boolean) to authenticated;

/*
 * Excel import: up to 500 rows of {code, name, category, base_unit, purchase_unit, purchase_factor,
 * reference_price, min_stock}. New ingredients only: a row whose code or name already exists is
 * skipped and reported. Rows are checked one by one; a bad row does not stop the others.
 */
create or replace function public.inventory_import_ingredients(p_store uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb;
  v_no integer := 0;
  v_created integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_code text;
begin
  perform public.inventory_require(p_store);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500 then
    raise exception 'invalid rows' using errcode = '22023';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_no := v_no + 1;
    v_code := public.inventory_clean_code(v_row ->> 'code');
    if exists (select 1 from public.inventory_ingredients i where i.store_id = p_store
        and (i.code = v_code or lower(btrim(i.name)) = lower(btrim(coalesce(v_row ->> 'name', ''))))) then
      v_skipped := v_skipped || jsonb_build_object('row', v_no, 'name', v_row ->> 'name', 'reason', 'exists');
      continue;
    end if;
    begin
      perform public.inventory_save_ingredient(p_store, null, v_row - 'image_path');
      v_created := v_created + 1;
    exception when check_violation or invalid_parameter_value or unique_violation or numeric_value_out_of_range then
      v_skipped := v_skipped || jsonb_build_object('row', v_no, 'name', v_row ->> 'name', 'reason', 'invalid');
    end;
  end loop;
  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end;
$$;
revoke all on function public.inventory_import_ingredients(uuid, jsonb) from public, anon;
grant execute on function public.inventory_import_ingredients(uuid, jsonb) to authenticated;

/*
 * Ingredient list with stock. p_filter: all | active | inactive | low | out. Money (reference price,
 * average cost, value) only for the owner.
 */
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
  ), base as (
    select i.*, coalesce(s.qty, 0) as qty, coalesce(s.value, 0) as value
    from public.inventory_ingredients i left join stock s on s.ingredient_id = i.id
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
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'code', p.code, 'name', p.name, 'category', p.category, 'image_path', p.image_path,
        'base_unit', p.base_unit, 'purchase_unit', p.purchase_unit, 'purchase_factor', p.purchase_factor,
        'min_stock', p.min_stock, 'active', p.active, 'qty', p.qty,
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

-- One ingredient: details, open lots, last 30 movements and (owner) price history.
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
    'lots', coalesce((select jsonb_agg(jsonb_build_object('received_on', l.received_on, 'expiry_date', l.expiry_date,
        'qty_received', l.qty_received, 'qty_remaining', l.qty_remaining, 'source', l.source_kind,
        'unit_cost', case when v_owner then l.unit_cost end) order by l.expiry_date nulls last, l.received_on)
      from public.inventory_lots l where l.ingredient_id = p_id and l.qty_remaining > 0), '[]'::jsonb),
    'movements', coalesce((select jsonb_agg(m order by m.id desc) from (
        select t.id, t.kind, t.occurred_on, t.created_at, t.qty_delta, t.qty_after,
          case when v_owner then t.unit_cost end as unit_cost, case when v_owner then t.value_delta end as value_delta,
          coalesce(r.code, s.code, c.code) as document
        from public.inventory_transactions t
        left join public.inventory_receipts r on t.kind = 'receipt' and r.id = t.source_id
        left join public.inventory_issues s on t.kind = 'issue' and s.id = t.source_id
        left join public.inventory_counts c on t.kind = 'count' and c.id = t.source_id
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

-- Active ingredients for the line pickers of receipts, issues and stock-takes.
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
      'reference_price', case when v_owner then i.reference_price_vnd end) order by i.category, i.name)
    from public.inventory_ingredients i where i.store_id = p_store and i.active), '[]'::jsonb);
end;
$$;
revoke all on function public.inventory_ingredient_options(uuid) from public, anon;
grant execute on function public.inventory_ingredient_options(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Suppliers
-- ---------------------------------------------------------------------------
create or replace function public.inventory_save_supplier(p_store uuid, p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public.inventory_require(p_store);
  if p_id is null then
    insert into public.inventory_suppliers (store_id, name, phone, address, contact_name, note, created_by, updated_by)
    values (p_store, btrim(coalesce(p_data ->> 'name', '')), btrim(coalesce(p_data ->> 'phone', '')), btrim(coalesce(p_data ->> 'address', '')),
      btrim(coalesce(p_data ->> 'contact_name', '')), btrim(coalesce(p_data ->> 'note', '')), auth.uid(), auth.uid())
    returning id into v_id;
    return v_id;
  end if;
  update public.inventory_suppliers s set name = btrim(coalesce(p_data ->> 'name', '')), phone = btrim(coalesce(p_data ->> 'phone', '')),
    address = btrim(coalesce(p_data ->> 'address', '')), contact_name = btrim(coalesce(p_data ->> 'contact_name', '')),
    note = btrim(coalesce(p_data ->> 'note', '')), updated_by = auth.uid()
  where s.id = p_id and s.store_id = p_store;
  if not found then raise exception 'supplier not found' using errcode = 'P0002'; end if;
  return p_id;
end;
$$;
revoke all on function public.inventory_save_supplier(uuid, uuid, jsonb) from public, anon;
grant execute on function public.inventory_save_supplier(uuid, uuid, jsonb) to authenticated;

create or replace function public.inventory_set_supplier_active(p_store uuid, p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.inventory_require(p_store);
  update public.inventory_suppliers s set active = coalesce(p_active, true), updated_by = auth.uid()
  where s.id = p_id and s.store_id = p_store;
  if not found then raise exception 'supplier not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.inventory_set_supplier_active(uuid, uuid, boolean) from public, anon;
grant execute on function public.inventory_set_supplier_active(uuid, uuid, boolean) to authenticated;

create or replace function public.inventory_suppliers_list(p_store uuid, p_search text, p_include_inactive boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform public.inventory_require(p_store);
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'address', s.address,
      'contact_name', s.contact_name, 'active', s.active,
      'receipts', (select count(*) from public.inventory_receipts r where r.supplier_id = s.id and r.status = 'confirmed'),
      'last_received_on', (select max(r.received_on) from public.inventory_receipts r where r.supplier_id = s.id and r.status = 'confirmed')
    ) order by s.active desc, s.name)
    from public.inventory_suppliers s
    where s.store_id = p_store and (coalesce(p_include_inactive, false) or s.active)
      and (v_search is null or s.name ilike '%' || v_search || '%' or s.phone ilike '%' || v_search || '%')), '[]'::jsonb);
end;
$$;
revoke all on function public.inventory_suppliers_list(uuid, text, boolean) from public, anon;
grant execute on function public.inventory_suppliers_list(uuid, text, boolean) to authenticated;

-- A supplier with its receipts and the ingredients it supplied (prices and totals for the owner).
create or replace function public.inventory_supplier(p_store uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean;
  v_row public.inventory_suppliers;
begin
  perform public.inventory_require(p_store);
  v_owner := public.inventory_can_see_cost(p_store);
  select * into v_row from public.inventory_suppliers s where s.id = p_id and s.store_id = p_store;
  if not found then raise exception 'supplier not found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'id', v_row.id, 'name', v_row.name, 'phone', v_row.phone, 'address', v_row.address, 'contact_name', v_row.contact_name,
    'note', v_row.note, 'active', v_row.active, 'can_see_cost', v_owner,
    'receipts', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'code', r.code, 'received_on', r.received_on,
        'status', r.status, 'total', case when v_owner then r.total_vnd end) order by r.received_on desc, r.created_at desc)
      from (select * from public.inventory_receipts r where r.supplier_id = p_id and r.status <> 'cancelled'
        order by r.received_on desc, r.created_at desc limit 50) r), '[]'::jsonb),
    'ingredients', coalesce((select jsonb_agg(x order by x ->> 'name') from (
        select jsonb_build_object('id', i.id, 'name', i.name, 'base_unit', i.base_unit, 'receipts', count(distinct r.id),
          'last_received_on', max(r.received_on),
          'last_price', case when v_owner then (array_agg(l.unit_price_vnd order by r.received_on desc, r.confirmed_at desc))[1] end,
          'last_unit', (array_agg(case when l.unit = 'purchase' then i.purchase_unit else i.base_unit end order by r.received_on desc, r.confirmed_at desc))[1]
        ) as x
        from public.inventory_receipt_lines l
        join public.inventory_receipts r on r.id = l.receipt_id and r.status = 'confirmed'
        join public.inventory_ingredients i on i.id = l.ingredient_id
        where r.supplier_id = p_id group by i.id, i.name, i.base_unit) y), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.inventory_supplier(uuid, uuid) from public, anon;
grant execute on function public.inventory_supplier(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Stock receipts: draft (editable), then confirmed once (posted, frozen) or cancelled.
-- ---------------------------------------------------------------------------
/*
 * Saves a draft. p_id null creates one (p_key makes a repeated request return the same draft).
 * p_header: supplier_id, received_on, shipping_fee, note. p_lines: see inventory_read_lines.
 */
create or replace function public.inventory_save_receipt(p_store uuid, p_id uuid, p_key uuid, p_header jsonb, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_status text;
  v_supplier uuid;
  v_day date;
  v_fee bigint := 0;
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
    insert into public.inventory_receipts (store_id, warehouse_id, code, supplier_id, received_on, shipping_fee_vnd, note, request_key, created_by, updated_by)
    values (p_store, public.inventory_default_warehouse(p_store), public.inventory_next_code(p_store, 'receipt'), v_supplier, v_day, v_fee,
      btrim(coalesce(p_header ->> 'note', '')), p_key, auth.uid(), auth.uid())
    returning id into v_id;
  else
    select r.id, r.status into v_id, v_status from public.inventory_receipts r where r.id = p_id and r.store_id = p_store for update;
    if v_id is null then raise exception 'receipt not found' using errcode = 'P0002'; end if;
    if v_status <> 'draft' then raise exception 'receipt is closed' using errcode = '55000'; end if;
    update public.inventory_receipts r set supplier_id = v_supplier, received_on = v_day, shipping_fee_vnd = v_fee,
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

/*
 * Confirms a draft: shipping is shared by line amount (by quantity when every price is 0), each line
 * is posted at its amount plus its share, and the ingredient's reference price becomes the price per
 * purchase unit of this receipt. Confirming twice posts nothing more.
 */
create or replace function public.inventory_confirm_receipt(p_store uuid, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_receipt public.inventory_receipts;
  v_line record;
  v_total_amount numeric;
  v_total_base numeric;
  v_count integer;
  v_shared numeric := 0;
  v_share numeric;
  v_no integer := 0;
begin
  perform public.inventory_require(p_store);
  select * into v_receipt from public.inventory_receipts r where r.id = p_id and r.store_id = p_store for update;
  if not found then raise exception 'receipt not found' using errcode = 'P0002'; end if;
  if v_receipt.status = 'confirmed' then return jsonb_build_object('id', p_id, 'already', true); end if;
  if v_receipt.status <> 'draft' then raise exception 'receipt is closed' using errcode = '55000'; end if;
  select coalesce(sum(l.amount_vnd), 0), coalesce(sum(l.base_quantity), 0), count(*) into v_total_amount, v_total_base, v_count
  from public.inventory_receipt_lines l where l.receipt_id = p_id;
  if v_count = 0 then raise exception 'receipt has no lines' using errcode = '22023'; end if;

  perform set_config('growdesk.inventory_posting', 'on', true);
  perform set_config('growdesk.inventory_receipt', p_id::text, true);
  for v_line in
    select l.*, i.purchase_factor as ingredient_factor from public.inventory_receipt_lines l
    join public.inventory_ingredients i on i.id = l.ingredient_id
    where l.receipt_id = p_id order by l.line_no
  loop
    v_no := v_no + 1;
    v_share := case
      when v_receipt.shipping_fee_vnd = 0 then 0
      when v_no = v_count then v_receipt.shipping_fee_vnd - v_shared
      when v_total_amount > 0 then round(v_receipt.shipping_fee_vnd * v_line.amount_vnd / v_total_amount, 2)
      else round(v_receipt.shipping_fee_vnd * v_line.base_quantity / v_total_base, 2)
    end;
    v_shared := v_shared + v_share;
    update public.inventory_receipt_lines l set shipping_vnd = v_share where l.id = v_line.id;
    perform public.inventory_post(p_store, v_receipt.warehouse_id, v_line.ingredient_id, 'receipt', p_id, v_line.id,
      v_receipt.received_on, v_line.base_quantity, v_line.amount_vnd + v_share, v_line.expiry_date);
    -- Reference price: per purchase unit when the ingredient has one, else per base unit (without shipping).
    update public.inventory_ingredients i set reference_price_vnd = round(case
        when i.purchase_factor is null then v_line.unit_price_vnd / v_line.factor
        else v_line.unit_price_vnd / v_line.factor * i.purchase_factor end)::bigint,
      updated_by = auth.uid()
    where i.id = v_line.ingredient_id;
  end loop;
  update public.inventory_receipts r set status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid(),
    total_vnd = v_total_amount + v_receipt.shipping_fee_vnd, updated_by = auth.uid()
  where r.id = p_id;
  perform set_config('growdesk.inventory_receipt', '', true);
  perform set_config('growdesk.inventory_posting', 'off', true);
  return jsonb_build_object('id', p_id, 'already', false);
end;
$$;
revoke all on function public.inventory_confirm_receipt(uuid, uuid) from public, anon;
grant execute on function public.inventory_confirm_receipt(uuid, uuid) to authenticated;

create or replace function public.inventory_cancel_receipt(p_store uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  perform public.inventory_require(p_store);
  select r.status into v_status from public.inventory_receipts r where r.id = p_id and r.store_id = p_store for update;
  if v_status is null then raise exception 'receipt not found' using errcode = 'P0002'; end if;
  if v_status = 'cancelled' then return; end if;
  if v_status <> 'draft' then raise exception 'receipt is closed' using errcode = '55000'; end if;
  update public.inventory_receipts r set status = 'cancelled', updated_by = auth.uid() where r.id = p_id;
end;
$$;
revoke all on function public.inventory_cancel_receipt(uuid, uuid) from public, anon;
grant execute on function public.inventory_cancel_receipt(uuid, uuid) to authenticated;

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

-- ---------------------------------------------------------------------------
-- Stock issues: created and posted at once; every line or none (not enough stock refuses all).
-- ---------------------------------------------------------------------------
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
  v_warehouse := public.inventory_default_warehouse(p_store);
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

-- ---------------------------------------------------------------------------
-- Stock-takes: a sheet of active ingredients (optionally one category), counts typed in, then
-- confirmed once: each counted line moves the stock to the count. A gain is valued at the average
-- cost (the reference price per base unit when the stock is empty): this is how opening stock is entered.
-- ---------------------------------------------------------------------------
create or replace function public.inventory_start_count(p_store uuid, p_key uuid, p_category text, p_note text)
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
  values (p_store, public.inventory_default_warehouse(p_store), public.inventory_next_code(p_store, 'count'),
    public.finance_business_date(now()), v_category, btrim(coalesce(p_note, '')), p_key, auth.uid())
  returning id into v_id;
  insert into public.inventory_count_lines (store_id, count_id, ingredient_id)
  select p_store, v_id, i.id from public.inventory_ingredients i
  where i.store_id = p_store and i.active and (v_category is null or i.category = v_category);
  return v_id;
end;
$$;
revoke all on function public.inventory_start_count(uuid, uuid, text, text) from public, anon;
grant execute on function public.inventory_start_count(uuid, uuid, text, text) to authenticated;

-- Saves typed counts: [{ingredient_id, counted_qty | null}] (null clears the count of that line).
create or replace function public.inventory_save_count(p_store uuid, p_id uuid, p_counted_on date, p_lines jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_item jsonb;
  v_qty numeric;
begin
  perform public.inventory_require(p_store);
  select c.status into v_status from public.inventory_counts c where c.id = p_id and c.store_id = p_store for update;
  if v_status is null then raise exception 'count not found' using errcode = 'P0002'; end if;
  if v_status <> 'draft' then raise exception 'count is closed' using errcode = '55000'; end if;
  perform public.inventory_check_day(p_counted_on);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 3000 then
    raise exception 'invalid lines' using errcode = '22023';
  end if;
  update public.inventory_counts c set counted_on = p_counted_on where c.id = p_id;
  for v_item in select * from jsonb_array_elements(p_lines) loop
    if coalesce(v_item ->> 'ingredient_id', '') !~* '^[0-9a-f-]{36}$' then raise exception 'invalid line' using errcode = '22023'; end if;
    v_qty := null;
    if v_item ->> 'counted_qty' is not null then
      if (v_item ->> 'counted_qty') !~ '^[0-9]+(\.[0-9]{1,3})?$' then raise exception 'invalid count' using errcode = '22023'; end if;
      v_qty := (v_item ->> 'counted_qty')::numeric;
    end if;
    update public.inventory_count_lines l set counted_qty = v_qty
    where l.count_id = p_id and l.ingredient_id = (v_item ->> 'ingredient_id')::uuid;
  end loop;
end;
$$;
revoke all on function public.inventory_save_count(uuid, uuid, date, jsonb) from public, anon;
grant execute on function public.inventory_save_count(uuid, uuid, date, jsonb) to authenticated;

create or replace function public.inventory_confirm_count(p_store uuid, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_count public.inventory_counts;
  v_line record;
  v_qty numeric;
  v_value numeric;
  v_basis numeric;
  v_diff numeric;
  v_cost numeric;
  v_changed integer := 0;
begin
  perform public.inventory_require(p_store);
  select * into v_count from public.inventory_counts c where c.id = p_id and c.store_id = p_store for update;
  if not found then raise exception 'count not found' using errcode = 'P0002'; end if;
  if v_count.status = 'confirmed' then return jsonb_build_object('id', p_id, 'already', true); end if;
  if v_count.status <> 'draft' then raise exception 'count is closed' using errcode = '55000'; end if;
  if not exists (select 1 from public.inventory_count_lines l where l.count_id = p_id and l.counted_qty is not null) then
    raise exception 'nothing counted' using errcode = '22023';
  end if;
  perform set_config('growdesk.inventory_posting', 'on', true);
  for v_line in
    select l.id, l.ingredient_id, l.counted_qty, i.reference_price_vnd, i.purchase_factor
    from public.inventory_count_lines l join public.inventory_ingredients i on i.id = l.ingredient_id
    where l.count_id = p_id and l.counted_qty is not null order by l.ingredient_id
  loop
    insert into public.inventory_balances (store_id, warehouse_id, ingredient_id) values (p_store, v_count.warehouse_id, v_line.ingredient_id)
    on conflict (warehouse_id, ingredient_id) do nothing;
    select b.qty, b.value into v_qty, v_value from public.inventory_balances b
    where b.warehouse_id = v_count.warehouse_id and b.ingredient_id = v_line.ingredient_id for update;
    v_diff := v_line.counted_qty - v_qty;
    v_basis := case when v_qty > 0 then v_value / v_qty
      else coalesce(v_line.reference_price_vnd::numeric / coalesce(v_line.purchase_factor, 1), 0) end;
    v_cost := null;
    if v_diff <> 0 then
      v_cost := public.inventory_post(p_store, v_count.warehouse_id, v_line.ingredient_id, 'count', p_id, v_line.id,
        v_count.counted_on, v_diff, case when v_diff > 0 then round(v_diff * v_basis, 4) end, null);
      v_changed := v_changed + 1;
    end if;
    update public.inventory_count_lines l set system_qty = v_qty, diff_qty = v_diff,
      unit_cost = coalesce(v_cost, round(v_basis, 4)),
      diff_value = coalesce((select t.value_delta from public.inventory_transactions t where t.kind = 'count' and t.source_line_id = v_line.id), 0)
    where l.id = v_line.id;
  end loop;
  update public.inventory_counts c set status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid() where c.id = p_id;
  perform set_config('growdesk.inventory_posting', 'off', true);
  return jsonb_build_object('id', p_id, 'already', false, 'changed', v_changed);
end;
$$;
revoke all on function public.inventory_confirm_count(uuid, uuid) from public, anon;
grant execute on function public.inventory_confirm_count(uuid, uuid) to authenticated;

create or replace function public.inventory_cancel_count(p_store uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  perform public.inventory_require(p_store);
  select c.status into v_status from public.inventory_counts c where c.id = p_id and c.store_id = p_store for update;
  if v_status is null then raise exception 'count not found' using errcode = 'P0002'; end if;
  if v_status = 'cancelled' then return; end if;
  if v_status <> 'draft' then raise exception 'count is closed' using errcode = '55000'; end if;
  update public.inventory_counts c set status = 'cancelled' where c.id = p_id;
end;
$$;
revoke all on function public.inventory_cancel_count(uuid, uuid) from public, anon;
grant execute on function public.inventory_cancel_count(uuid, uuid) to authenticated;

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
    'can_see_cost', v_owner,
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
-- Overview, ledger and reconciliation
-- ---------------------------------------------------------------------------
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
    'expiring', (select count(*) from lots where expiry_date >= v_today),
    'expired', (select count(*) from lots where expiry_date < v_today),
    'value', case when v_owner then (select round(coalesce(sum(value), 0), 0) from stock) end,
    'drafts', (select count(*) from public.inventory_receipts r where r.store_id = p_store and r.status = 'draft')
      + (select count(*) from public.inventory_counts c where c.store_id = p_store and c.status = 'draft'),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'base_unit', s.base_unit,
        'qty', s.qty, 'min_stock', s.min_stock) order by (s.qty > 0), s.qty / nullif(s.min_stock, 0) nulls first, s.name)
      from (select * from stock where qty <= 0 or (min_stock > 0 and qty <= min_stock)
        order by (qty > 0), qty / nullif(min_stock, 0) nulls first, name limit 12) s), '[]'::jsonb),
    'lots', coalesce((select jsonb_agg(jsonb_build_object('ingredient_id', l.ingredient_id, 'name', l.name, 'base_unit', l.base_unit,
        'expiry_date', l.expiry_date, 'qty', l.qty_remaining) order by l.expiry_date, l.name)
      from (select * from lots order by expiry_date, name limit 12) l), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(m order by m.id desc) from (
        select t.id, t.kind, t.occurred_on, t.created_at, t.qty_delta, i.name, i.base_unit,
          case when v_owner then round(t.value_delta, 0) end as value_delta, coalesce(r.code, s.code, c.code) as document
        from public.inventory_transactions t join public.inventory_ingredients i on i.id = t.ingredient_id
        left join public.inventory_receipts r on t.kind = 'receipt' and r.id = t.source_id
        left join public.inventory_issues s on t.kind = 'issue' and s.id = t.source_id
        left join public.inventory_counts c on t.kind = 'count' and c.id = t.source_id
        where t.store_id = p_store order by t.id desc limit 10) m), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_overview(uuid) from public, anon;
grant execute on function public.inventory_overview(uuid) to authenticated;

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
        'document_id', b.source_id, 'document', coalesce(r.code, s.code, c.code),
        'detail', case b.kind when 'issue' then s.kind else null end,
        'created_by_name', (select coalesce(nullif(pr.display_name, ''), u.email::text) from auth.users u
          left join public.profiles pr on pr.id = u.id where u.id = b.created_by)) order by b.occurred_on desc, b.id desc)
      from (select * from base order by occurred_on desc, id desc
        limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b
      join public.inventory_ingredients i on i.id = b.ingredient_id
      left join public.inventory_receipts r on b.kind = 'receipt' and r.id = b.source_id
      left join public.inventory_issues s on b.kind = 'issue' and s.id = b.source_id
      left join public.inventory_counts c on b.kind = 'count' and c.id = b.source_id), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_transactions_list(uuid, date, date, uuid, text, integer, integer) from public, anon;
grant execute on function public.inventory_transactions_list(uuid, date, date, uuid, text, integer, integer) to authenticated;

-- Balances against the ledger (last row per ingredient and the sums) and against the open lots.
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
      from joined j where j.balance_qty <> j.ledger_qty or j.balance_value <> j.ledger_value or j.lot_qty <> j.balance_qty), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.inventory_reconcile(uuid) from public, anon;
grant execute on function public.inventory_reconcile(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Ingredient images: private bucket, "<store id>/<uuid>.<ext>", anyone with inventory.manage.
-- Policies name the object's own column objects.name (see 202612230002).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-ingredient-images', 'store-ingredient-images', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.inventory_image_in_use(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.inventory_ingredients i where i.image_path = p_path);
$$;
revoke all on function public.inventory_image_in_use(text) from public, anon;
grant execute on function public.inventory_image_in_use(text) to authenticated;

drop policy if exists store_ingredient_images_read on storage.objects;
drop policy if exists store_ingredient_images_insert on storage.objects;
drop policy if exists store_ingredient_images_delete on storage.objects;
create policy store_ingredient_images_read on storage.objects for select to authenticated
  using (bucket_id = 'store-ingredient-images' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.inventory_can_use(s.id)));
create policy store_ingredient_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-ingredient-images' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.inventory_can_use(s.id)));
create policy store_ingredient_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-ingredient-images' and exists (select 1 from public.stores s
    where s.id::text = (storage.foldername(objects.name))[1] and public.inventory_can_use(s.id))
    and not public.inventory_image_in_use(objects.name));

-- ---------------------------------------------------------------------------
-- Audit (data_change_log) and the owner's change log: group "inventory".
-- ---------------------------------------------------------------------------
do $$
declare
  spec record;
begin
  for spec in select * from (values
    ('inventory_ingredients', 'id', 'updated_by'),
    ('inventory_suppliers', 'id', 'updated_by'),
    ('inventory_receipts', 'id', 'request_key,updated_by'),
    ('inventory_issues', 'id', 'request_key'),
    ('inventory_counts', 'id', 'request_key'),
    ('inventory_warehouses', 'id', '')
  ) as t(tbl, keys, ignored) loop
    execute format('drop trigger if exists audit_data_change on public.%I', spec.tbl);
    execute format('create trigger audit_data_change after insert or update or delete on public.%I
      for each row execute function public.audit_data_change(%L, %L)', spec.tbl, spec.keys, spec.ignored);
  end loop;
end;
$$;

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
    'inventory_ingredients', 'inventory_suppliers', 'inventory_receipts', 'inventory_issues', 'inventory_counts', 'inventory_warehouses'];
  tables text[] := case p_group
    when 'bank' then array['store_payment_methods']
    when 'menu' then array['products', 'product_options', 'product_option_groups']
    when 'store' then array['stores']
    when 'staff' then array['store_members', 'store_staff_invitations']
    when 'promotions' then array['store_promotions']
    when 'finance' then array['product_costs', 'store_expenses', 'order_adjustments']
    when 'inventory' then array['inventory_ingredients', 'inventory_suppliers', 'inventory_receipts', 'inventory_issues', 'inventory_counts', 'inventory_warehouses']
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
