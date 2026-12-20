-- A square logo for the GrowFood customer app, set by an admin next to the web logo and favicon.
-- The app shows it in place of its built-in logo; null keeps the built-in one.
alter table public.platform_general_settings
  add column if not exists app_logo_url text
  check (app_logo_url is null or (app_logo_url ~ '^https://' and length(app_logo_url) <= 1000));

comment on column public.platform_general_settings.app_logo_url is
  'Square logo of the customer app (public platform-assets URL); null = the logo built into the app.';

-- Existing platform_general_settings_read / _update policies apply.
grant select (app_logo_url) on public.platform_general_settings to anon, authenticated;
grant update (app_logo_url) on public.platform_general_settings to authenticated;
