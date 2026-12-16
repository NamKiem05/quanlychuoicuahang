-- Orders placed by a signed-in customer belong to their account in every store mode, so the
-- "Đơn của tôi" list (customer_orders, customer_order_detail) also shows food orders. Until now only
-- retail orders were linked (require_retail_customer_auth, 202611180044); food orders stay guest
-- orders when nobody is signed in, exactly as before.
--
-- Not linked:
--   * orders entered by the store's own members (staff take-order, kitchen, cashier): the caller is
--     the staff member, not the customer;
--   * dine-in rounds (table_id set): they belong to the table, not to a personal account;
--   * dedicated platform accounts, anonymous or unverified users and banned users.
begin;

create function public.link_customer_order_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  customer uuid := auth.uid();
begin
  if new.customer_user_id is not null or customer is null or new.table_id is not null then
    return new;
  end if;
  if public.has_store_role(new.store_id) or public.is_dedicated_platform_account(customer) then
    return new;
  end if;
  if exists (
    select 1 from auth.users u
    where u.id = customer and u.email_confirmed_at is not null
      and coalesce(u.is_anonymous, false) = false
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    new.customer_user_id := customer;
  end if;
  return new;
end; $$;
revoke all on function public.link_customer_order_account() from public, anon, authenticated;

-- Fires before require_retail_customer_auth (triggers of one event run in name order); for retail
-- orders that trigger still demands a verified customer and sets the same account.
create trigger link_customer_order_account before insert on public.orders
for each row execute function public.link_customer_order_account();

commit;
