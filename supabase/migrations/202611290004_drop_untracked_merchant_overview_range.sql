begin;

-- get_merchant_overview(uuid, date, date) was created directly in the test
-- project and never existed in supabase/migrations or git history. The app only
-- calls get_merchant_overview(uuid) from 202611180017_merchant_overview.sql.
-- Its definition was security invoker with has_store_role and RLS, so it did not
-- expose other stores' data; it is dropped to keep projects aligned with migrations.
drop function if exists public.get_merchant_overview(uuid, date, date);

commit;
