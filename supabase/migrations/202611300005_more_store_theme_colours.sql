-- Six more brand colours for stores (Màu thương hiệu): red, amber, teal, purple, brown, charcoal.
-- Only stores.theme_preset changes. Theme Studio manifests keep their own list of four colours
-- (theme manifest validators) and the theme builder only offers those four.
begin;

alter table public.stores drop constraint stores_theme_preset_check;
alter table public.stores add constraint stores_theme_preset_check
  check (theme_preset in ('green', 'orange', 'blue', 'rose', 'red', 'amber', 'teal', 'purple', 'brown', 'charcoal'));

commit;
