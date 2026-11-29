begin;

-- Theme Studio design tab: spacing, text, border/shadow and background image for blocks.
-- Existing keys keep their rules (same body as 202611290003 for those keys).
--   marginTop, marginBottom   0..160 px   paddingY, paddingX 0..96 px
--   borderWidth 0..8 px, borderColor #rrggbb   overlay 0..80 (% darkness over the image)
--   textAlign start|center|end   textSize sm|md|lg   shadow none|sm|md|lg   backgroundFit cover|contain
--   backgroundImage: theme-studio storage key, same pattern as block images.
create or replace function public.theme_block_appearance_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare field record; minimum integer; maximum integer; choice text;
begin
 if jsonb_typeof(value) is distinct from 'object' then return false; end if;
 for field in select * from jsonb_each(value) loop
  if field.key in ('background','text','button','borderColor') then
   if jsonb_typeof(field.value) is distinct from 'string' or field.value#>>'{}' !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
  elsif field.key in ('textAlign','textSize','shadow','backgroundFit') then
   if jsonb_typeof(field.value) is distinct from 'string' then return false; end if;
   choice := field.value#>>'{}';
   if not ((field.key='textAlign' and choice in ('start','center','end'))
     or (field.key='textSize' and choice in ('sm','md','lg'))
     or (field.key='shadow' and choice in ('none','sm','md','lg'))
     or (field.key='backgroundFit' and choice in ('cover','contain'))) then return false; end if;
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

-- Publishing and theme creation refuse configs that reference deleted images.
-- Background images live in block appearance, so they are checked too.
create or replace function public.theme_missing_release_assets(config jsonb)
returns bigint language sql stable security definer set search_path='' as $$
  select count(distinct asset.key) from jsonb_array_elements(coalesce(config->'pages','[]'::jsonb)) p
  cross join lateral jsonb_array_elements(coalesce(p->'blocks','[]'::jsonb)) b
  cross join lateral (values (b->>'image'), (b->'appearance'->>'backgroundImage')) asset(key)
  where asset.key is not null
  and not exists(select 1 from storage.objects o where o.bucket_id='platform-assets' and o.name=asset.key);
$$;

commit;
