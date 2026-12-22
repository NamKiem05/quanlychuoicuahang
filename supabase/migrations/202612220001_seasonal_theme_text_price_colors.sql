-- Seasonal themes: card text and price colours on the app home page, after 202612210011.
--   colors.price                  the price colour of dishes in home sections
--   colors.text                   (already allowed) now also the card text colour there
--   section_text_colors, section_price_colors
--                                 the same two colours per home section code, which win
-- Only the validator changes; existing configs stay valid.

-- The config of a theme, draft or published. Every key is optional; unknown keys are refused.
--   colors:   { primary|secondary|background|surface|text|border|button|accent|price|section_title|tabbar: "#rrggbb" }
--   images:   { thumbnail|logo|banner|background|decoration|icon|illustration
--              |scene|section_badge|section_badge_2|section_badge_3|edge|divider|tabbar|box_background
--              |corner_left|corner_right|tabbar_background
--              |tab_home|tab_favorites|tab_orders|tab_notifications|tab_account: image path }
--   effects:  { snow|apricot_blossom|peach_blossom|fireworks|hearts|sparkle:
--               { "enabled": boolean, "intensity": 1|2|3 } }
--   section_images: { <homepage section code, ^[a-z][a-z0-9_]{1,59}$>: image path }, at most 40
--   section_title_colors, section_text_colors, section_price_colors:
--                 { <homepage section code>: "#rrggbb" }, at most 40 each
--   section_corner_left, section_corner_right: { <homepage section code>: image path }, at most 40 each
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
  map_key text;
begin
  if jsonb_typeof(value) is distinct from 'object' then return false; end if;
  if exists (select 1 from jsonb_object_keys(value) k where k not in ('colors', 'images', 'section_images', 'section_corner_left',
    'section_corner_right', 'section_title_colors', 'section_text_colors', 'section_price_colors', 'effects', 'greeting')) then
    return false;
  end if;

  if value ? 'colors' then
    if jsonb_typeof(value -> 'colors') is distinct from 'object' then return false; end if;
    for item in select * from jsonb_each(value -> 'colors') loop
      if item.key not in ('primary', 'secondary', 'background', 'surface', 'text', 'border', 'button', 'accent', 'price', 'section_title', 'tabbar')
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
        'scene', 'section_badge', 'section_badge_2', 'section_badge_3', 'edge', 'divider', 'tabbar', 'box_background',
        'corner_left', 'corner_right', 'tabbar_background', 'tab_home', 'tab_favorites', 'tab_orders',
        'tab_notifications', 'tab_account')
        or not public.seasonal_theme_image_path_valid(item.value) then
        return false;
      end if;
    end loop;
  end if;

  foreach map_key in array array['section_images', 'section_corner_left', 'section_corner_right'] loop
    if value ? map_key then
      if jsonb_typeof(value -> map_key) is distinct from 'object'
        or (select count(*) from jsonb_object_keys(value -> map_key)) > 40 then
        return false;
      end if;
      for item in select * from jsonb_each(value -> map_key) loop
        if item.key !~ '^[a-z][a-z0-9_]{1,59}$' or not public.seasonal_theme_image_path_valid(item.value) then
          return false;
        end if;
      end loop;
    end if;
  end loop;

  foreach map_key in array array['section_title_colors', 'section_text_colors', 'section_price_colors'] loop
    if value ? map_key then
      if jsonb_typeof(value -> map_key) is distinct from 'object'
        or (select count(*) from jsonb_object_keys(value -> map_key)) > 40 then
        return false;
      end if;
      for item in select * from jsonb_each(value -> map_key) loop
        if item.key !~ '^[a-z][a-z0-9_]{1,59}$'
          or jsonb_typeof(item.value) is distinct from 'string'
          or (item.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$' then
          return false;
        end if;
      end loop;
    end if;
  end loop;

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
