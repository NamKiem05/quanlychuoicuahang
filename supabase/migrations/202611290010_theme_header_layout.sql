begin;

-- Theme header layout, stored with the other header settings in the home page's
-- retailBrand (validated here rather than in theme_manifest_valid):
--   headerLayout       stacked (brand row, menu below) | inline (brand, menu, cart in one row)
--                      | centered (brand centered, menu below)
--   headerBackground, headerText  #rrggbb      headerBorder  boolean (line under the header)
--   catalogLink        boolean, false hides "Xem tất cả sản phẩm"
--   headerSticky       boolean, keeps the header at the top while scrolling. Kept here instead of
--                      settings.design.header, which would also switch on the full custom design mode.
-- Existing keys keep the rules of 202611280015_retail_header_brand.sql.
create or replace function public.theme_retail_brand_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare field record;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for field in select * from jsonb_each(value) loop
  if not (case field.key
   when 'logoWidth' then jsonb_typeof(field.value)='number' and field.value#>>'{}' ~ '^(2[4-9]|[3-8][0-9]|9[0-6])$'
   when 'gap' then jsonb_typeof(field.value)='number' and field.value#>>'{}' ~ '^([0-9]|[12][0-9]|3[0-2])$'
   when 'nameSize' then jsonb_typeof(field.value)='number' and field.value#>>'{}' ~ '^(1[2-9]|[23][0-9]|40)$'
   when 'align' then jsonb_typeof(field.value)='string' and field.value#>>'{}' in ('start','center','end')
   when 'nameColor' then jsonb_typeof(field.value)='string' and field.value#>>'{}' ~ '^#[0-9a-fA-F]{6}$'
   when 'showName' then jsonb_typeof(field.value)='boolean'
   when 'headerLayout' then jsonb_typeof(field.value)='string' and field.value#>>'{}' in ('stacked','inline','centered')
   when 'headerBackground' then jsonb_typeof(field.value)='string' and field.value#>>'{}' ~ '^#[0-9a-fA-F]{6}$'
   when 'headerText' then jsonb_typeof(field.value)='string' and field.value#>>'{}' ~ '^#[0-9a-fA-F]{6}$'
   when 'headerBorder' then jsonb_typeof(field.value)='boolean'
   when 'catalogLink' then jsonb_typeof(field.value)='boolean'
   when 'headerSticky' then jsonb_typeof(field.value)='boolean'
   else false end) then return false; end if;
 end loop;
 return true;
end;
$$;

commit;
