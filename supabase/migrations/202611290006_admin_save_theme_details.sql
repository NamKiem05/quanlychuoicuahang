begin;

-- One place to edit a theme's details: the library edit form. It now also edits the
-- price and extra compatible families, which before could only be changed from the
-- Studio form (admin_save_theme_library kept both unchanged). Edits an existing
-- theme only; creating and copying stay in admin_create_theme_from_source.
-- The draft content is not sent by the client: the current draft is reused, so
-- editing details never overwrites work saved from the Studio.
create function public.admin_save_theme_details(
  theme uuid, expected_revision integer, title text, slug text, summary text, family text,
  compatibility text[], price integer, theme_category text, image_url text, thumbnail text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  item public.storefront_template_catalog%rowtype;
  families constant text[] := array['food','fashion','beauty','electronics','home','general'];
  extra text[];
  saved uuid;
begin
  perform public.theme_admin_required();
  if theme is null or expected_revision is null or expected_revision<0
    or title is null or char_length(btrim(title)) not between 2 and 100
    or slug is null or char_length(slug)>80 or slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or summary is null or char_length(summary)>1000
    or family is null or not (family=any(families))
    or compatibility is null or not (compatibility <@ families)
    or price is null or price not between 0 and 100000000
    or theme_category is null or char_length(theme_category)>80
    or (image_url is not null and (char_length(image_url)>2048 or image_url !~ '^https://[^/@?#[:space:]]+([/?#]|$)'
      or image_url ~ '[[:space:]]' or strpos(image_url,chr(92))>0))
    or (thumbnail is not null and (char_length(thumbnail)>2048 or thumbnail !~ '^https://[^/@?#[:space:]]+([/?#]|$)'
      or thumbnail ~ '[[:space:]]' or strpos(thumbnail,chr(92))>0)) then
    raise exception 'invalid theme metadata' using errcode='22023';
  end if;
  select * into item from public.storefront_template_catalog where id=theme for update;
  if not found or item.draft_revision<>expected_revision then
    raise exception 'theme draft changed' using errcode='40001';
  end if;
  -- The primary family is implied; store the extra families once each, in a stable order.
  select coalesce(array_agg(f order by array_position(families,f)),'{}') into extra
  from (select distinct unnest(compatibility) f) c where f<>family;
  saved := public.admin_save_theme(theme,expected_revision,btrim(title),slug,btrim(summary),family,extra,price,image_url,item.draft);
  update public.storefront_template_catalog set category=btrim(theme_category), thumbnail_url=thumbnail where id=saved;
  return saved;
end;
$$;

alter function public.admin_save_theme_details(uuid,integer,text,text,text,text,text[],integer,text,text,text) owner to postgres;
revoke all on function public.admin_save_theme_details(uuid,integer,text,text,text,text,text[],integer,text,text,text) from public, anon, authenticated;
grant execute on function public.admin_save_theme_details(uuid,integer,text,text,text,text,text[],integer,text,text,text) to authenticated;

commit;
