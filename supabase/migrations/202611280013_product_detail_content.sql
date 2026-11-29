begin;
create function public.theme_product_detail_content_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare section record; field record;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for section in select * from jsonb_each(value) loop
  if section.key='reviewsFirst' then
   if jsonb_typeof(section.value) is distinct from 'boolean' then return false; end if;
   continue;
  end if;
  if section.key not in ('description','reviews') or jsonb_typeof(section.value) is distinct from 'object' then return false; end if;
  for field in select * from jsonb_each(section.value) loop
   if not (case field.key
    when 'title' then jsonb_typeof(field.value)='string' and field.value#>>'{}' ~ '[^[:space:]]' and char_length(field.value#>>'{}') <= 60
    when 'appearance' then public.theme_block_appearance_valid(field.value)
    when 'fontSize' then section.key='description' and jsonb_typeof(field.value)='number' and field.value#>>'{}' ~ '^(1[2-9]|2[0-9]|3[0-2])$'
    when 'limit' then section.key='reviews' and jsonb_typeof(field.value)='number' and field.value#>>'{}' ~ '^([1-9]|10)$'
    when 'rating' then section.key='reviews' and jsonb_typeof(field.value)='string' and field.value#>>'{}' in ('stars','score')
    else false end) then return false; end if;
  end loop;
 end loop;
 return true;
end;
$$;

create or replace function public.theme_product_detail_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare panel record; field record;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for panel in select * from jsonb_each(value) loop
  if panel.key='content' then
   if not public.theme_product_detail_content_valid(panel.value) then return false; end if;
   continue;
  end if;
  if panel.key not in ('gallery','purchase') or jsonb_typeof(panel.value) is distinct from 'object' then return false; end if;
  for field in select * from jsonb_each(panel.value) loop
   if not (case field.key
    when 'ratio' then panel.key='gallery' and jsonb_typeof(field.value)='string' and field.value#>>'{}' in ('16/9','4/3','1/1')
    when 'position' then panel.key='gallery' and jsonb_typeof(field.value)='string' and field.value#>>'{}' in ('left','right')
    when 'fit' then panel.key='gallery' and jsonb_typeof(field.value)='string' and field.value#>>'{}' in ('cover','contain')
    when 'titleSize' then panel.key='purchase' and jsonb_typeof(field.value)='number' and field.value#>>'{}' ~ '^(1[2-9]|[2-6][0-9]|7[0-2])$'
    when 'priceSize' then panel.key='purchase' and jsonb_typeof(field.value)='number' and field.value#>>'{}' ~ '^(1[2-9]|[2-6][0-9]|7[0-2])$'
    when 'options' then panel.key='purchase' and jsonb_typeof(field.value)='string' and field.value#>>'{}' in ('wrap','stack')
    when 'appearance' then panel.key='purchase' and public.theme_block_appearance_valid(field.value)
    when 'buttons' then panel.key='purchase' and public.theme_block_appearance_valid(field.value)
    else false end) then return false; end if;
  end loop;
 end loop;
 return true;
end;
$$;

commit;

