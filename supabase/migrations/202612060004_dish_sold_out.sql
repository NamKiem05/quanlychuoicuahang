-- Quick "sold out" for dishes (decided 2026-12-06): the kitchen, cashier, manager or owner marks a
-- dish as sold out for the rest of the day, without the menu permission and without touching stock.
--   products.sold_out_until: the dish cannot be ordered until then (null = available).
--   It comes back by itself at 04:00 (Asia/Ho_Chi_Minh), so a quán open past midnight keeps it off
--   for the whole night; "Còn món" brings it back earlier.
--   Every channel is covered by one trigger on order_items (website, table QR, any later channel),
--   with the same error as an empty stock, so the existing messages to the guest apply.
-- Needs 202612060001_store_staff_roles.sql (has_store_permission). Rerunning: safe.
begin;

alter table public.products add column if not exists sold_out_until timestamptz;

/** The next 04:00 in Vietnam: before 04:00 that is today, otherwise tomorrow. */
create or replace function public.dish_sold_out_reopens_at()
returns timestamptz language sql stable set search_path = '' as $$
  select (pg_catalog.date_trunc('day', (now() at time zone 'Asia/Ho_Chi_Minh') - interval '4 hours')
    + interval '1 day 4 hours') at time zone 'Asia/Ho_Chi_Minh';
$$;

/**
 * Marks a dish sold out until the next 04:00, or available again. Allowed to whoever works the
 * kitchen (orders.kitchen) or the menu (menu.manage) of the dish's store. Returns the new value.
 */
create or replace function public.store_set_product_sold_out(target_product uuid, sold_out boolean)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_until timestamptz;
begin
  if sold_out is null then raise exception 'invalid request' using errcode = '22023'; end if;
  select store_id into v_store from public.products where id = target_product and status = 'active';
  if v_store is null then raise exception 'product not found' using errcode = 'P0002'; end if;
  if not (public.has_store_permission(v_store, 'orders.kitchen') or public.has_store_permission(v_store, 'menu.manage')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  v_until := case when sold_out then public.dish_sold_out_reopens_at() end;
  update public.products set sold_out_until = v_until where id = target_product;
  return v_until;
end;
$$;

/** No order line for a dish that is sold out right now (same message as an empty stock). */
create or replace function public.order_items_refuse_sold_out_dish()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.product_id is not null and exists (
    select 1 from public.products p where p.id = new.product_id and p.sold_out_until > now()
  ) then
    raise exception 'product is out of stock' using errcode = 'P0002';
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_refuse_sold_out_dish on public.order_items;
create trigger order_items_refuse_sold_out_dish
  before insert on public.order_items
  for each row execute function public.order_items_refuse_sold_out_dish();

revoke all on function public.dish_sold_out_reopens_at(), public.store_set_product_sold_out(uuid, boolean),
  public.order_items_refuse_sold_out_dish() from public, anon, authenticated;
grant execute on function public.store_set_product_sold_out(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Rollback (by hand): drop trigger order_items_refuse_sold_out_dish on public.order_items;
--   drop function public.order_items_refuse_sold_out_dish(), public.store_set_product_sold_out(uuid, boolean),
--   public.dish_sold_out_reopens_at(); alter table public.products drop column sold_out_until;
