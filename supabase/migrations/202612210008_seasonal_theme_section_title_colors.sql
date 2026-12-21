-- Seasonal themes: title colours for home sections on a box picture, after 202612210007.
--   colors.section_title    one colour for every section title on a box picture
--   section_title_colors    { <homepage section code>: "#rrggbb" }, at most 40; wins over section_title
-- Only the validator changes; existing configs stay valid.

-- The config of a theme, draft or published. Every key is optional; unknown keys are refused.
--   colors:   { primary|secondary|background|surface|text|border|button|accent|section_title: "#rrggbb" }
--   images:   { thumbnail|logo|banner|background|decoration|icon|illustration
--              |scene|section_badge|section_badge_2|section_badge_3|edge|divider|tabbar|box_background: image path }
--   effects:  { snow|apricot_blossom|peach_blossom|fireworks|hearts|sparkle:
--               { "enabled": boolean, "intensity": 1|2|3 } }
--   section_images: { <homepage section code, ^[a-z][a-z0-9_]{1,59}$>: image path }, at most 40
--   section_title_colors: { <homepage section code>: "#rrggbb" }, at most 40
--   greeting: short line shown on the app home header (at most 60 characters)
create or replace function public.seasonal_theme_config_valid(value jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  item record;
  effect jsonb;
begin
  if jsonb_typeof(value) is distinct from 'object' then return false; end if;
  if exists (select 1 from jsonb_object_keys(value) k where k not in ('colors', 'images', 'section_images', 'section_title_colors', 'effects', 'greeting')) then
    return false;
  end if;

  if value ? 'colors' then
    if jsonb_typeof(value -> 'colors') is distinct from 'object' then return false; end if;
    for item in select * from jsonb_each(value -> 'colors') loop
      if item.key not in ('primary', 'secondary', 'background', 'surface', 'text', 'border', 'button', 'accent', 'section_title')
        or jsonb_typeof(item.value) is distinct from 'string'
        or (item.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$' then
        return false;
      end if;
    end loop;
  end if;

  if value ? 'images' then
    if jsonb_typeof(value -> 'images') is distinct from 'object' then return false; end if;
    for item in select * from jsonb_each(value -> 'images') loop
      if item.key not in ('thumbnail', 'logo', 'banner', 'background', 'decoration', 'icon', 'illustration',
        'scene', 'section_badge', 'section_badge_2', 'section_badge_3', 'edge', 'divider', 'tabbar', 'box_background')
        or not public.seasonal_theme_image_path_valid(item.value) then
        return false;
      end if;
    end loop;
  end if;

  if value ? 'section_images' then
    if jsonb_typeof(value -> 'section_images') is distinct from 'object'
      or (select count(*) from jsonb_object_keys(value -> 'section_images')) > 40 then
      return false;
    end if;
    for item in select * from jsonb_each(value -> 'section_images') loop
      if item.key !~ '^[a-z][a-z0-9_]{1,59}$' or not public.seasonal_theme_image_path_valid(item.value) then
        return false;
      end if;
    end loop;
  end if;

  if value ? 'section_title_colors' then
    if jsonb_typeof(value -> 'section_title_colors') is distinct from 'object'
      or (select count(*) from jsonb_object_keys(value -> 'section_title_colors')) > 40 then
      return false;
    end if;
    for item in select * from jsonb_each(value -> 'section_title_colors') loop
      if item.key !~ '^[a-z][a-z0-9_]{1,59}$'
        or jsonb_typeof(item.value) is distinct from 'string'
        or (item.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$' then
        return false;
      end if;
    end loop;
  end if;

  if value ? 'effects' then
    if jsonb_typeof(value -> 'effects') is distinct from 'object' then return false; end if;
    for item in select * from jsonb_each(value -> 'effects') loop
      effect := item.value;
      if item.key not in ('snow', 'apricot_blossom', 'peach_blossom', 'fireworks', 'hearts', 'sparkle')
        or jsonb_typeof(effect) is distinct from 'object'
        or exists (select 1 from jsonb_object_keys(effect) k where k not in ('enabled', 'intensity'))
        or jsonb_typeof(effect -> 'enabled') is distinct from 'boolean'
        or jsonb_typeof(effect -> 'intensity') is distinct from 'number'
        or (effect ->> 'intensity') not in ('1', '2', '3') then
        return false;
      end if;
    end loop;
  end if;

  if value ? 'greeting' then
    if jsonb_typeof(value -> 'greeting') is distinct from 'string'
      or char_length(value ->> 'greeting') > 60
      or (value ->> 'greeting') ~ '[<>]' then
      return false;
    end if;
  end if;

  return true;
end;
$$;
