begin;

-- Custom component templates: keep design (appearance) with the content, and let
-- platform admins edit and delete them. Run after 202611290007, whose
-- theme_block_appearance_valid accepts the extended design keys.
-- Templates are copied into a theme when inserted, so editing or deleting a template
-- never changes themes that already use it.
alter table public.storefront_component_templates
  add column appearance jsonb check (
    appearance is null or (
      public.theme_block_appearance_valid(appearance)
      -- Theme images live under a per-theme folder; a shared template must not point into one.
      and not appearance ? 'backgroundImage'
    )
  ),
  add column updated_at timestamptz not null default now();

grant update (name, builder, appearance, updated_at), delete on public.storefront_component_templates to authenticated;

create policy storefront_component_templates_update on public.storefront_component_templates
  for update to authenticated
  using ((select public.is_platform_admin()))
  with check ((select public.is_platform_admin()));

create policy storefront_component_templates_delete on public.storefront_component_templates
  for delete to authenticated
  using ((select public.is_platform_admin()));

commit;
