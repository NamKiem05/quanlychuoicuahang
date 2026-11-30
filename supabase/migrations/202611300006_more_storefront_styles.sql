-- Three more storefront styles (Mẫu giao diện): bold, fresh, classic.
-- Only stores.storefront_style changes. Theme Studio manifests keep their own list of four
-- styles (theme manifest validators) and the theme builder only offers those four.
begin;

-- The original check was declared inline without a name, so find it by its definition.
do $$
declare constraint_name text;
begin
  for constraint_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.stores'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%storefront_style%'
  loop
    execute format('alter table public.stores drop constraint %I', constraint_name);
  end loop;
end $$;

alter table public.stores add constraint stores_storefront_style_check
  check (storefront_style in ('original', 'modern', 'cozy', 'minimal', 'bold', 'fresh', 'classic'));

commit;
