begin;
create or replace function public.theme_product_detail_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare panel record; field record;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for panel in select * from jsonb_each(value) loop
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
