-- Menu order (202612060012): the merchant arranges categories and the dishes inside each category
-- (/dashboard/menu/order); storefronts and the dine-in menu follow categories.sort_order, products.sort_order.
--
--   * products.sort_order is new; existing rows are numbered in the order shoppers saw until now
--     (categories by sort_order then creation, dishes newest first), so nothing moves on its own.
--   * New categories and dishes, and dishes moved to another category, go to the end of their list
--     (triggers, so the dashboard forms, the menu import and the bulk move all behave the same).
--   * reorder_menu() saves the whole arrangement in one transaction; it needs menu.manage and RLS still applies.

alter table public.products add column if not exists sort_order integer not null default 0;

with ranked as (
  select id, row_number() over (partition by store_id order by sort_order, created_at, id)::integer as position
  from public.categories
)
update public.categories c set sort_order = r.position from ranked r where c.id = r.id and c.sort_order <> r.position;

with ranked as (
  select id, row_number() over (partition by store_id, category_id order by created_at desc, id)::integer as position
  from public.products
)
update public.products p set sort_order = r.position from ranked r where p.id = r.id;

create index if not exists products_store_category_sort_idx on public.products (store_id, category_id, sort_order);

-- 0 means "not placed yet": put it after the last one. Rows inserted by one statement are numbered in turn,
-- because a BEFORE trigger sees the rows the same statement already wrote.
create or replace function public.place_new_category_last()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.sort_order = 0 then
    select coalesce(max(c.sort_order), 0) + 1 into new.sort_order from public.categories c where c.store_id = new.store_id;
  end if;
  return new;
end;
$$;

create or replace function public.place_dish_last_in_category()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.sort_order <> 0 then return new; end if;
  if tg_op = 'UPDATE' and new.category_id is not distinct from old.category_id then return new; end if;
  select coalesce(max(p.sort_order), 0) + 1 into new.sort_order
  from public.products p
  where p.store_id = new.store_id and p.category_id is not distinct from new.category_id and p.id <> new.id;
  return new;
end;
$$;

revoke all on function public.place_new_category_last() from public, anon, authenticated;
revoke all on function public.place_dish_last_in_category() from public, anon, authenticated;

drop trigger if exists categories_place_last on public.categories;
create trigger categories_place_last before insert on public.categories
  for each row execute function public.place_new_category_last();

drop trigger if exists products_place_last on public.products;
create trigger products_place_last before insert or update of category_id on public.products
  for each row execute function public.place_dish_last_in_category();

-- p_categories: the store's categories in display order. p_products: dishes in display order (grouped by
-- category; only the order within a category matters). Ids of other stores are ignored.
create or replace function public.reorder_menu(p_store uuid, p_categories uuid[], p_products uuid[])
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_store is null or not public.has_store_permission(p_store, 'menu.manage') then
    raise exception 'menu_reorder_forbidden' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_categories), 0) > 500 or coalesce(cardinality(p_products), 0) > 3000 then
    raise exception 'menu_reorder_too_many' using errcode = '22023';
  end if;

  update public.categories c set sort_order = x.position::integer
  from unnest(coalesce(p_categories, '{}'::uuid[])) with ordinality as x(id, position)
  where c.id = x.id and c.store_id = p_store and c.sort_order <> x.position;

  update public.products p set sort_order = x.position::integer
  from unnest(coalesce(p_products, '{}'::uuid[])) with ordinality as x(id, position)
  where p.id = x.id and p.store_id = p_store and p.sort_order <> x.position;
end;
$$;

revoke all on function public.reorder_menu(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.reorder_menu(uuid, uuid[], uuid[]) to authenticated;

notify pgrst, 'reload schema';
