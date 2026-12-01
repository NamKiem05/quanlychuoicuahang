-- Run only on GrowDesk Test after 202612010003_reserved_store_slugs.sql; everything is rolled back.
-- Checks: renaming a store to an app route is refused, other renames and unrelated updates pass.
begin;
do $$
declare
  target uuid;
  refused boolean;
  bad text;
begin
  select id into target from public.stores order by created_at limit 1;
  if target is null then raise exception 'no store to test with'; end if;

  foreach bad in array array['phap-ly', 'customer', 'support-tickets', 'admin'] loop
    refused := false;
    begin update public.stores set slug = bad where id = target;
    exception when others then refused := sqlerrm = 'reserved_store_slug'; end;
    if not refused then raise exception 'slug % was accepted', bad; end if;
  end loop;

  update public.stores set slug = 'reserved-test-' || left(replace(gen_random_uuid()::text, '-', ''), 8) where id = target;
  update public.stores set name = name where id = target;
end; $$;
rollback;
