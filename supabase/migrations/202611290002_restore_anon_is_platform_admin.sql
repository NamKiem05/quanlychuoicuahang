begin;

-- Public storefront policies on stores, categories, products, reviews,
-- store_payment_methods, product_option_groups and product_options are
-- `to anon, authenticated` and reference is_platform_admin(). Postgres checks
-- EXECUTE on every function in a policy expression, so anon needs the grant
-- even though `status = 'active'` usually decides the row first.
-- 202611140001_initial_schema.sql granted it; the test project had lost it
-- outside migrations. For anon, auth.uid() is null and the function returns false.
grant execute on function public.is_platform_admin() to anon;

commit;
