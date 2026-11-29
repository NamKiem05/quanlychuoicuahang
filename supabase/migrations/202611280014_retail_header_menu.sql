begin;
create function public.theme_retail_menu_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare item jsonb; field record; ids text[] := '{}';
 uid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
 if jsonb_typeof(value) is distinct from 'object' or jsonb_typeof(value->'mode') is distinct from 'string'
  or value->>'mode' not in ('auto','custom') or jsonb_typeof(value->'links') is distinct from 'array'
  or value - array['mode','links','align','colors'] <> '{}'::jsonb then return false; end if;
 if value ? 'align' and (jsonb_typeof(value->'align') is distinct from 'string' or value->>'align' not in ('start','center','end')) then return false; end if;
 if value ? 'colors' then
  if jsonb_typeof(value->'colors') is distinct from 'object' then return false; end if;
  for field in select * from jsonb_each(value->'colors') loop
   if field.key not in ('text','hover','active') or jsonb_typeof(field.value) is distinct from 'string'
    or field.value#>>'{}' !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
  end loop;
 end if;
 if jsonb_array_length(value->'links') > 16 then return false; end if;
 for item in select jsonb_array_elements(value->'links') loop
  if jsonb_typeof(item) is distinct from 'object'
   or item - array['id','label','kind','target','hidden'] <> '{}'::jsonb
   or jsonb_typeof(item->'id') is distinct from 'string' or item->>'id' !~* uid or lower(item->>'id')=any(ids)
   or jsonb_typeof(item->'label') is distinct from 'string' or item->>'label' !~ '[^[:space:]]' or char_length(item->>'label')>60
   or jsonb_typeof(item->'kind') is distinct from 'string' or jsonb_typeof(item->'target') is distinct from 'string'
   or (item ? 'hidden' and jsonb_typeof(item->'hidden') is distinct from 'boolean') then return false; end if;
  if not (case item->>'kind'
   when 'page' then item->>'target' ~* uid
   when 'category' then item->>'target' ~ '[^[:space:]]' and char_length(item->>'target')<=100
   when 'external' then item->>'target' ~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?#]|$)'
    and char_length(item->>'target')<=2048 and item->>'target' !~ '[[:space:]]' and strpos(item->>'target',chr(92))=0
   else false end) then return false; end if;
  ids:=array_append(ids,lower(item->>'id'));
 end loop;
 return true;
end;
$$;

create or replace function public.theme_manifest_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
 builder jsonb; page jsonb; block jsonb; meta jsonb; field record; homepage boolean := false;
 ids text[] := '{}'; slugs text[] := '{}';
 kinds constant text[] := array['home','products','product','category','search','cart','contact','about','custom'];
 uid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
 if not (value ? 'schemaVersion') then return public.theme_manifest_v1_valid(value); end if;
 if value->'schemaVersion' is distinct from '2'::jsonb
   or not public.theme_manifest_v1_valid(value - 'schemaVersion' - 'pages')
   or jsonb_typeof(value->'pages') is distinct from 'array' then return false; end if;
 if jsonb_array_length(value->'pages') > 16 then return false; end if;
 for page in select jsonb_array_elements(value->'pages') loop
  if jsonb_typeof(page) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(page)) <> (case when page ? 'meta' then 8 else 7 end)
   or not (page ?& array['id','kind','slug','title','description','visible','blocks'])
   or coalesce(page->>'id','') !~* uid or lower(page->>'id')=any(ids)
   or not coalesce((page->>'kind')=any(kinds),false)
   or coalesce(page->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
   or char_length(page->>'slug')>64 or (page->>'slug')=any(slugs)
   or (case when page->>'kind'='custom' then (page->>'slug')=any(kinds) else page->>'slug'<>page->>'kind' end)
   or jsonb_typeof(page->'title') is distinct from 'string' or char_length(page->>'title')>100
   or jsonb_typeof(page->'description') is distinct from 'string' or char_length(page->>'description')>240
   or jsonb_typeof(page->'visible') is distinct from 'boolean'
   or (page->>'kind'<>'custom' and page->'visible'='false'::jsonb)
   or jsonb_typeof(page->'blocks') is distinct from 'array' then return false; end if;
  if page ? 'meta' then
   meta := page->'meta';
   if jsonb_typeof(meta) <> 'object' then return false; end if;
   for field in select * from jsonb_each(meta) loop
    if not (case field.key
     when 'retailMenu' then page->>'kind'='home' and public.theme_retail_menu_valid(field.value)
     when 'detail' then page->>'kind'='product' and public.theme_product_detail_valid(field.value)
     when 'columns' then page->>'kind'<>'cart' and jsonb_typeof(field.value)='string'
       and field.value#>>'{}' in ('sidebar-left','sidebar-right')
     when 'cart' then page->>'kind'='cart' and public.theme_cart_appearance_valid(field.value)
     when 'template' then page->>'kind'='custom' and jsonb_typeof(field.value)='string'
       and field.value#>>'{}' in ('content','contact','faq','policy')
     when 'homepage' then jsonb_typeof(field.value)='boolean' and
       (field.value='false'::jsonb or (not homepage and page->'visible'='true'::jsonb
         and page->>'kind' in ('home','custom','about','contact')))
     when 'navigation' then jsonb_typeof(field.value)='boolean'
     when 'noindex' then jsonb_typeof(field.value)='boolean'
     when 'seoTitle' then jsonb_typeof(field.value)='string' and char_length(field.value#>>'{}')<=100
     when 'ogTitle' then jsonb_typeof(field.value)='string' and char_length(field.value#>>'{}')<=100
     when 'seoDescription' then jsonb_typeof(field.value)='string' and char_length(field.value#>>'{}')<=240
     when 'ogDescription' then jsonb_typeof(field.value)='string' and char_length(field.value#>>'{}')<=240
     when 'createdAt' then jsonb_typeof(field.value)='string' and field.value#>>'{}' ~ '^[0-9]{4}(-[0-9]{2}){2}T[0-9]{2}(:[0-9]{2}){2}[.][0-9]{3}Z$'
     when 'updatedAt' then jsonb_typeof(field.value)='string' and field.value#>>'{}' ~ '^[0-9]{4}(-[0-9]{2}){2}T[0-9]{2}(:[0-9]{2}){2}[.][0-9]{3}Z$'
     when 'ogImage' then jsonb_typeof(field.value)='string' and char_length(field.value#>>'{}')<=2048
       and field.value#>>'{}' ~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?#]|$)'
       and field.value#>>'{}' !~ '[[:space:]]' and strpos(field.value#>>'{}',chr(92))=0
     else false end) then return false; end if;
   end loop;
   if meta->'homepage'='true'::jsonb then homepage := true; end if;
  end if;
  if jsonb_array_length(page->'blocks')>16 then return false; end if;
  ids:=array_append(ids,lower(page->>'id')); slugs:=array_append(slugs,page->>'slug');
  for block in select jsonb_array_elements(page->'blocks') loop
   if jsonb_typeof(block) is distinct from 'object' then return false; end if;
   if (select count(*) from jsonb_object_keys(block)) <> (6 + (block ? 'image')::integer + (block ? 'builder')::integer + (block ? 'appearance')::integer + (block ? 'region')::integer)
    or not (block ?& array['id','kind','title','copy','limit','hidden'])
    or coalesce(block->>'id','') !~* uid or lower(block->>'id')=any(ids)
    or not coalesce(block->>'kind' in ('announcement','story','contact','testimonials','categories','new_arrivals','food_menu','fashion_collection','beauty_collection','electronics_collection','home_collection'),false)
    or jsonb_typeof(block->'title') is distinct from 'string' or char_length(block->>'title')>100
    or jsonb_typeof(block->'copy') is distinct from 'string' or char_length(block->>'copy')>500
    or jsonb_typeof(block->'limit') is distinct from 'number' or coalesce(block->>'limit','') !~ '^([1-9]|1[0-2])$'
    or jsonb_typeof(block->'hidden') is distinct from 'boolean'
    or (block ? 'region' and (page->>'kind'='cart' or block->'region' is distinct from to_jsonb('sidebar'::text)))
    or (block ? 'appearance' and not public.theme_block_appearance_valid(block->'appearance'))
    or (block ? 'image' and (block->>'kind'<>'announcement'
      or jsonb_typeof(block->'image') is distinct from 'string'
      or block->>'image' !~ '^theme-studio/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](png|jpg|webp)$'))
    then return false; end if;
   if block ? 'builder' then
    builder := block->'builder';
    if block->>'kind' <> 'announcement'
      or jsonb_typeof(builder) is distinct from 'object'
      or jsonb_typeof(builder->'type') is distinct from 'string'
      or builder->>'type' !~ '^[a-z][a-z0-9_]{0,39}$'
      or jsonb_typeof(builder->'props') is distinct from 'object'
      or pg_column_size(builder) > 8192 then return false; end if;
    if (builder ? 'parts' and (builder->>'type' <> 'hero' or not public.theme_banner_parts_valid(builder->'parts')))
      or (builder ? 'card' and (builder->>'type' <> 'products' or not public.theme_product_card_valid(builder->'card')))
      or (builder ? 'grid' and (builder->>'type' <> 'products' or not public.theme_product_grid_valid(builder->'grid')))
      or (select count(*) from jsonb_object_keys(builder)) <> (2 + (builder ? 'parts')::integer + (builder ? 'card')::integer + (builder ? 'grid')::integer)
      or (select count(*) from jsonb_object_keys(builder->'props')) > 16 then return false; end if;
    for field in select * from jsonb_each(builder->'props') loop
     if field.key !~ '^[a-z][a-zA-Z0-9_]{0,39}$'
       or not (case jsonb_typeof(field.value)
        when 'string' then char_length(field.value#>>'{}') <= 500
        when 'number' then field.value#>>'{}' ~ '^([1-9]|1[0-2])$'
        else false end) then return false; end if;
    end loop;
   end if;
   ids:=array_append(ids,lower(block->>'id'));
  end loop;
 end loop;
 return true;
end;
$$;

commit;






