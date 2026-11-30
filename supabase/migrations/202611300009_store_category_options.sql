-- Business categories with their merchandise mode for signed-in users.
--
-- The food-only MVP shows and accepts only food categories when a store is created.
-- get_business_category_options returns id and name only, so the app read the mode with the
-- service-role key; when that key failed, store creation showed "Không tải được ngành hàng".
-- This function gives the mode to any signed-in user (category names and modes are not secret),
-- so the merchant flow no longer needs the service role.
begin;

create function public.get_store_category_options()
returns table(id uuid, name text, merchandise_mode text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, coalesce(c.merchandise_mode, 'general')
  from public.business_categories c
  where auth.uid() is not null
  order by c.name, c.id;
$$;
revoke all on function public.get_store_category_options() from public, anon, authenticated;
grant execute on function public.get_store_category_options() to authenticated;

commit;
