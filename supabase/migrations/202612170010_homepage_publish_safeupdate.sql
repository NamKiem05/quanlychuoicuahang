-- Publishing and restoring the app homepage failed from the admin page ("Chưa lưu được").
-- Requests through the Data API run with the safeupdate extension, which refuses a DELETE that has
-- no WHERE clause; both functions emptied whole tables that way. Same functions, with "where true".
-- Grants are unchanged (create or replace keeps them).

create or replace function public.homepage_publish_snapshot(p_note text, p_by uuid, p_restored_from uuid)
returns public.homepage_versions language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.homepage_versions;
  snap jsonb;
begin
  snap := jsonb_build_object(
    'sections', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort_order, s.code) from public.homepage_sections s), '[]'),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.section_id, i.sort_order, i.created_at) from public.homepage_section_items i), '[]'));
  update public.homepage_versions set status = 'archived' where status = 'published';
  insert into public.homepage_versions (version_no, status, note, snapshot, section_count, item_count,
                                        restored_from, published_by)
  values ((select coalesce(max(version_no), 0) + 1 from public.homepage_versions), 'published',
          left(btrim(coalesce(p_note, '')), 200), snap,
          jsonb_array_length(snap -> 'sections'), jsonb_array_length(snap -> 'items'),
          p_restored_from, p_by)
  returning * into v;
  delete from public.homepage_published_items where true;
  delete from public.homepage_published_sections where true;
  insert into public.homepage_published_sections select * from public.homepage_sections;
  insert into public.homepage_published_items select * from public.homepage_section_items;
  update public.homepage_config
     set published_version_id = v.id, published_at = v.published_at, published_by = p_by
   where id;
  return v;
end;
$$;

create or replace function public.admin_restore_homepage_version(p_version_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.homepage_versions;
  dropped integer;
begin
  if not public.has_platform_permission('content.manage') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  perform 1 from public.homepage_config where id for update;
  select * into v from public.homepage_versions where id = p_version_id;
  if not found then raise exception 'version not found' using errcode = 'P0002'; end if;
  delete from public.homepage_sections where true;
  insert into public.homepage_sections
  select * from jsonb_populate_recordset(null::public.homepage_sections, v.snapshot -> 'sections');
  insert into public.homepage_section_items
  select i.* from jsonb_populate_recordset(null::public.homepage_section_items, v.snapshot -> 'items') i
  where (i.product_id is null or exists (select 1 from public.products p where p.id = i.product_id))
    and (i.store_id is null or exists (select 1 from public.stores s where s.id = i.store_id));
  dropped := jsonb_array_length(v.snapshot -> 'items') - (select count(*) from public.homepage_section_items);
  return jsonb_build_object('version_no', v.version_no, 'sections', v.section_count, 'dropped_items', dropped);
end;
$$;
