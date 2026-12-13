-- Links to GrowDesk's own Facebook page and TikTok account, shown in the homepage footer.
-- Set by platform staff in /admin/settings; empty means the icon is hidden.
alter table public.platform_general_settings
  add column if not exists facebook_url text,
  add column if not exists tiktok_url text;

alter table public.platform_general_settings
  drop constraint if exists platform_general_settings_facebook_url_check,
  add constraint platform_general_settings_facebook_url_check
    check (facebook_url is null or (char_length(facebook_url) <= 300
      and facebook_url ~ '^https://(www\.|m\.)?(facebook\.com|fb\.com)/[A-Za-z0-9._~/?=&%-]+$')),
  drop constraint if exists platform_general_settings_tiktok_url_check,
  add constraint platform_general_settings_tiktok_url_check
    check (tiktok_url is null or (char_length(tiktok_url) <= 300
      and tiktok_url ~ '^https://(www\.)?tiktok\.com/@[A-Za-z0-9._-]+/?$'));

grant select (facebook_url, tiktok_url) on public.platform_general_settings to anon, authenticated;
