-- Free brand colour for a store (decided 2026-12-08): "Màu thương hiệu" gets a colour picker next to
-- the ten preset colours. When brand_color is set it replaces the preset's colours on the storefront
-- (the darker text tone and the soft background are derived from it in src/lib/brand-color.ts);
-- null keeps the preset (stores.theme_preset), as before. Lower-case #rrggbb only.
begin;

alter table public.stores add column brand_color text
  constraint stores_brand_color_hex check (brand_color is null or brand_color ~ '^#[0-9a-f]{6}$');

-- Public like theme_preset (the storefront reads it); owners edit it through the existing
-- stores_update_owner policy, as for the other appearance columns.
grant select (brand_color) on public.stores to anon, authenticated;
grant update (brand_color) on public.stores to authenticated;

commit;
