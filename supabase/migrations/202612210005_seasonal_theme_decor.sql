-- Seasonal themes: pictures that dress the customer app's home page, after 202612210004.
-- New picture keys, all optional (a theme without them keeps the plain look):
--   scene                       a wide picture under the home header (Christmas village, Tết street…)
--   section_badge(_2|_3)        stickers on the corner of each home section title (1 to 3, taken in turn)
--   edge                        a thin strip along the top of section titles (snow, flowers), repeated
--   divider                     a wide picture once between home sections (Santa's sleigh…)
--   tabbar                      a strip along the top of the bottom tab bar
-- Only the validator changes; existing configs stay valid.

-- The config of a theme, draft or published. Every key is optional; unknown keys are refused.
--   colors:   { primary|secondary|background|surface|text|border|button|accent: "#rrggbb" }
--   images:   { thumbnail|logo|banner|background|decoration|icon|illustration
--              |scene|section_badge|section_badge_2|section_badge_3|edge|divider|tabbar: image path }
--   effects:  { snow|apricot_blossom|peach_blossom|fireworks|hearts|sparkle:
--               { "enabled": boolean, "intensity": 1|2|3 } }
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
  if exists (select 1 from jsonb_object_keys(value) k where k not in ('colors', 'images', 'effects', 'greeting')) then
    return false;
  end if;

  if value ? 'colors' then
    if jsonb_typeof(value -> 'colors') is distinct from 'object' then return false; end if;
    for item in select * from jsonb_each(value -> 'colors') loop
      if item.key not in ('primary', 'secondary', 'background', 'surface', 'text', 'border', 'button', 'accent')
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
        'scene', 'section_badge', 'section_badge_2', 'section_badge_3', 'edge', 'divider', 'tabbar')
        or not public.seasonal_theme_image_path_valid(item.value) then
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
