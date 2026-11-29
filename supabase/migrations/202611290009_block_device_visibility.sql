begin;

-- Per-device block visibility for Theme Studio. Stored in block appearance as
-- hideOn = 'mobile' (shown on desktop only) or 'desktop' (shown on mobile only);
-- the storefront applies it with a 768px media query. Body otherwise identical to
-- 202611290007_block_appearance_extended.sql.
create or replace function public.theme_block_appearance_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare field record; minimum integer; maximum integer; choice text;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for field in select * from jsonb_each(value) loop
  if field.key in ('background','text','button','borderColor') then
   if jsonb_typeof(field.value) is distinct from 'string' or field.value#>>'{}' !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
  elsif field.key in ('textAlign','textSize','shadow','backgroundFit','hideOn') then
   if jsonb_typeof(field.value) is distinct from 'string' then return false; end if;
   choice := field.value#>>'{}';
   if not ((field.key='textAlign' and choice in ('start','center','end'))
     or (field.key='textSize' and choice in ('sm','md','lg'))
     or (field.key='shadow' and choice in ('none','sm','md','lg'))
     or (field.key='backgroundFit' and choice in ('cover','contain'))
     or (field.key='hideOn' and choice in ('mobile','desktop'))) then return false; end if;
  elsif field.key='backgroundImage' then
   if jsonb_typeof(field.value) is distinct from 'string' or field.value#>>'{}'
     !~ '^theme-studio/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](png|jpg|webp)$' then return false; end if;
  else
   case field.key
    when 'maxWidth' then minimum:=240; maximum:=1440;
    when 'minHeight' then minimum:=0; maximum:=720;
    when 'padding' then minimum:=0; maximum:=96;
    when 'radius' then minimum:=0; maximum:=64;
    when 'marginTop' then minimum:=0; maximum:=160;
    when 'marginBottom' then minimum:=0; maximum:=160;
    when 'paddingY' then minimum:=0; maximum:=96;
    when 'paddingX' then minimum:=0; maximum:=96;
    when 'borderWidth' then minimum:=0; maximum:=8;
    when 'overlay' then minimum:=0; maximum:=80;
    else return false;
   end case;
   if jsonb_typeof(field.value) is distinct from 'number' or field.value#>>'{}' !~ '^[0-9]{1,4}$' then return false; end if;
   if (field.value#>>'{}')::integer not between minimum and maximum then return false; end if;
  end if;
 end loop;
 return true;
end;
$$;

commit;
