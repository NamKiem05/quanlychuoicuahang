begin;

create or replace function public.theme_cart_appearance_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare field record; label record; panel record;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for field in select * from jsonb_each(value) loop
  case field.key
   when 'columns' then
    if not (case jsonb_typeof(field.value)
      when 'string' then field.value#>>'{}' in ('60-40','65-35','70-30')
      when 'number' then field.value#>>'{}' ~ '^(5[0-9]|6[0-9]|7[0-5])$'
      else false end) then return false; end if;
   when 'summary', 'list' then
    if not public.theme_block_appearance_valid(field.value) then return false; end if;
   when 'checkout' then
    if jsonb_typeof(field.value) is distinct from 'object' then return false; end if;
    for panel in select * from jsonb_each(field.value) loop
     if panel.key not in ('contact','delivery','payment','summary')
      or jsonb_typeof(panel.value) is distinct from 'object' then return false; end if;
     for label in select * from jsonb_each(panel.value) loop
      case label.key
       when 'appearance' then
        if not public.theme_block_appearance_valid(label.value) then return false; end if;
       when 'title' then
        if jsonb_typeof(label.value) is distinct from 'string' or label.value#>>'{}' !~ '[^[:space:]]'
         or char_length(label.value#>>'{}') > 60 then return false; end if;
       else return false;
      end case;
     end loop;
    end loop;
   when 'labels' then
    if jsonb_typeof(field.value) is distinct from 'object' then return false; end if;
    for label in select * from jsonb_each(field.value) loop
     if label.key not in ('title','summary','checkout') or jsonb_typeof(label.value) is distinct from 'string'
      or label.value#>>'{}' !~ '[^[:space:]]' or char_length(label.value#>>'{}') > 60 then return false; end if;
    end loop;
   else return false;
  end case;
 end loop;
 return true;
end;
$$;

commit;


