-- Seasonal themes (Tết, Giáng sinh, Valentine…): a layer of colours, pictures and light effects the
-- platform puts over its own surfaces (the GrowFood app first, store websites later) for a period.
-- It never changes layouts, carts, checkout or any order rule.
--
-- * Admins with content.manage edit a draft and publish it; every publish keeps a snapshot
--   (seasonal_theme_versions) so an earlier one can be brought back.
-- * Which theme is live is worked out from the clock when it is read, so it starts and ends on
--   time without a scheduled job: get_active_seasonal_theme().
-- * Clients only ever read the published config through that function; drafts stay with admins.

-- Pictures: paths in platform-assets/seasonal/, e.g. 'seasonal/5f0c…e1.webp'. Never outside links.
create or replace function public.seasonal_theme_image_path_valid(value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(value) = 'string'
    and (value #>> '{}') ~ '^seasonal/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$';
$$;

-- The config of a theme, draft or published. Every key is optional; unknown keys are refused.
--   colors:   { primary|secondary|background|surface|text|border|button|accent: "#rrggbb" }
--   images:   { thumbnail|logo|banner|background|decoration|icon|illustration: image path }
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
      if item.key not in ('thumbnail', 'logo', 'banner', 'background', 'decoration', 'icon', 'illustration')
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

create table public.seasonal_themes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(code) <= 40),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  kind text not null default 'custom' check (kind in (
    'tet', 'christmas', 'valentine', 'halloween', 'mid_autumn', 'black_friday', 'womens_day', 'custom'
  )),
  draft jsonb not null default '{}'::jsonb check (public.seasonal_theme_config_valid(draft)),
  published jsonb check (published is null or public.seasonal_theme_config_valid(published)),
  revision integer not null default 0 check (revision >= 0),
  -- 'auto': live from starts_at to ends_at. 'manual': live while manual_active is on.
  activation text not null default 'auto' check (activation in ('auto', 'manual')),
  starts_at timestamptz,
  ends_at timestamptz,
  manual_active boolean not null default false,
  -- The zone the admin entered the times in; times are stored as instants.
  time_zone text not null default 'Asia/Ho_Chi_Minh' check (time_zone in ('Asia/Ho_Chi_Minh')),
  paused boolean not null default false,
  -- Higher wins when two themes are live at once; then the one that started later.
  priority smallint not null default 0 check (priority between 0 and 100),
  -- Who sees it. 'app': the GrowFood app; 'stores': store websites that opt in; 'all': both.
  audience text not null default 'app' check (audience in ('app', 'stores', 'all')),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  published_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  check (starts_at is null or ends_at is null or ends_at > starts_at),
  check (published is null or activation = 'manual' or (starts_at is not null and ends_at is not null)),
  check ((published is null) = (revision = 0))
);

create index seasonal_themes_live_lookup on public.seasonal_themes (starts_at, ends_at)
  where published is not null and not paused;

create table public.seasonal_theme_versions (
  id bigint generated always as identity primary key,
  theme_id uuid not null references public.seasonal_themes(id) on delete cascade,
  revision integer not null check (revision > 0),
  config jsonb not null check (public.seasonal_theme_config_valid(config)),
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz not null default now(),
  unique (theme_id, revision)
);

alter table public.seasonal_themes enable row level security;
alter table public.seasonal_theme_versions enable row level security;
revoke all on public.seasonal_themes, public.seasonal_theme_versions from public, anon, authenticated;
-- Admins read the lists directly; every write goes through the functions below.
grant select on public.seasonal_themes, public.seasonal_theme_versions to authenticated;
create policy seasonal_themes_staff_read on public.seasonal_themes for select to authenticated
  using ((select public.has_platform_permission('content.manage')));
create policy seasonal_theme_versions_staff_read on public.seasonal_theme_versions for select to authenticated
  using ((select public.has_platform_permission('content.manage')));

-- Whether a theme is live at a moment.
create or replace function public.seasonal_theme_is_live(theme public.seasonal_themes, at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select theme.published is not null and not theme.paused and case theme.activation
    when 'manual' then theme.manual_active
    else theme.starts_at <= at and at < theme.ends_at
  end;
$$;

-- The live theme for an audience ('app' or 'stores'), or null. valid_until says when the answer may
-- next change by the clock alone (a scheduled start or end), so clients can cache until then.
create or replace function public.get_active_seasonal_theme(requested_audience text default 'app')
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with live as (
    select t.* from public.seasonal_themes t
    where public.seasonal_theme_is_live(t, now())
      and (t.audience = 'all' or t.audience = requested_audience)
    order by t.priority desc, t.starts_at desc nulls last, t.published_at desc
    limit 1
  ), next_change as (
    select min(moment) as at from (
      select t.starts_at as moment from public.seasonal_themes t
        where t.published is not null and not t.paused and t.activation = 'auto' and t.starts_at > now()
          and (t.audience = 'all' or t.audience = requested_audience)
      union all
      select t.ends_at from public.seasonal_themes t
        where t.published is not null and not t.paused and t.activation = 'auto' and t.ends_at > now()
          and (t.audience = 'all' or t.audience = requested_audience)
    ) moments
  )
  select jsonb_build_object(
    'theme', (select jsonb_build_object('id', l.id, 'code', l.code, 'name', l.name, 'kind', l.kind,
      'revision', l.revision, 'config', l.published) from live l),
    'valid_until', (select at from next_change)
  )
  where requested_audience in ('app', 'stores');
$$;

-- Admin writes. Each one checks content.manage here, whatever the caller claims.
create or replace function public.seasonal_theme_admin_required()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.has_platform_permission('content.manage') is not true then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

-- Creates (target null) or updates a theme's draft and settings. Returns its id.
-- payload: code, name, kind, draft, activation, starts_at, ends_at, priority, audience.
create or replace function public.admin_save_seasonal_theme(target uuid, payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved uuid;
begin
  perform public.seasonal_theme_admin_required();
  if jsonb_typeof(payload) is distinct from 'object' then raise exception 'invalid payload'; end if;

  if target is null then
    insert into public.seasonal_themes (code, name, kind, draft, activation, starts_at, ends_at, priority, audience,
      created_by, updated_by)
    values (payload ->> 'code', btrim(payload ->> 'name'), coalesce(payload ->> 'kind', 'custom'),
      coalesce(payload -> 'draft', '{}'::jsonb), coalesce(payload ->> 'activation', 'auto'),
      (payload ->> 'starts_at')::timestamptz, (payload ->> 'ends_at')::timestamptz,
      coalesce((payload ->> 'priority')::smallint, 0), coalesce(payload ->> 'audience', 'app'),
      auth.uid(), auth.uid())
    returning id into saved;
  else
    update public.seasonal_themes set
      code = payload ->> 'code',
      name = btrim(payload ->> 'name'),
      kind = coalesce(payload ->> 'kind', kind),
      draft = coalesce(payload -> 'draft', draft),
      activation = coalesce(payload ->> 'activation', activation),
      starts_at = (payload ->> 'starts_at')::timestamptz,
      ends_at = (payload ->> 'ends_at')::timestamptz,
      priority = coalesce((payload ->> 'priority')::smallint, priority),
      audience = coalesce(payload ->> 'audience', audience),
      updated_by = auth.uid(),
      updated_at = now()
    where id = target
    returning id into saved;
    if saved is null then raise exception 'theme not found' using errcode = 'P0002'; end if;
  end if;
  return saved;
end;
$$;

-- publish | pause | resume | activate | deactivate | duplicate | delete | restore (needs revision).
-- Returns the theme's id (the copy's for duplicate, null after delete).
create or replace function public.admin_seasonal_theme_action(target uuid, action text, requested_revision integer default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  theme public.seasonal_themes;
  copy_id uuid;
  copy_code text;
  snapshot jsonb;
begin
  perform public.seasonal_theme_admin_required();
  select * into theme from public.seasonal_themes where id = target for update;
  if not found then raise exception 'theme not found' using errcode = 'P0002'; end if;

  case action
  when 'publish' then
    if theme.activation = 'auto' and (theme.starts_at is null or theme.ends_at is null) then
      raise exception 'schedule required' using errcode = '22023';
    end if;
    update public.seasonal_themes set published = theme.draft, revision = theme.revision + 1,
      published_by = auth.uid(), published_at = now(), updated_by = auth.uid(), updated_at = now()
    where id = target;
    insert into public.seasonal_theme_versions (theme_id, revision, config, published_by)
    values (target, theme.revision + 1, theme.draft, auth.uid());
  when 'pause' then
    update public.seasonal_themes set paused = true, updated_by = auth.uid(), updated_at = now() where id = target;
  when 'resume' then
    update public.seasonal_themes set paused = false, updated_by = auth.uid(), updated_at = now() where id = target;
  when 'activate', 'deactivate' then
    if theme.activation <> 'manual' then raise exception 'not a manual theme' using errcode = '22023'; end if;
    if action = 'activate' and theme.published is null then raise exception 'publish first' using errcode = '22023'; end if;
    update public.seasonal_themes set manual_active = (action = 'activate'), updated_by = auth.uid(), updated_at = now()
    where id = target;
  when 'duplicate' then
    copy_code := left(theme.code, 30) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    insert into public.seasonal_themes (code, name, kind, draft, activation, starts_at, ends_at, priority, audience,
      created_by, updated_by)
    values (copy_code, left('Bản sao ' || theme.name, 80), theme.kind, theme.draft, theme.activation,
      theme.starts_at, theme.ends_at, theme.priority, theme.audience, auth.uid(), auth.uid())
    returning id into copy_id;
    return copy_id;
  when 'delete' then
    delete from public.seasonal_themes where id = target;
    return null;
  when 'restore' then
    select config into snapshot from public.seasonal_theme_versions
    where theme_id = target and revision = requested_revision;
    if snapshot is null then raise exception 'version not found' using errcode = 'P0002'; end if;
    update public.seasonal_themes set draft = snapshot, updated_by = auth.uid(), updated_at = now() where id = target;
  else
    raise exception 'unknown action' using errcode = '22023';
  end case;
  return target;
end;
$$;

revoke all on function public.seasonal_theme_image_path_valid(jsonb), public.seasonal_theme_config_valid(jsonb),
  public.seasonal_theme_is_live(public.seasonal_themes, timestamptz), public.get_active_seasonal_theme(text),
  public.seasonal_theme_admin_required(), public.admin_save_seasonal_theme(uuid, jsonb),
  public.admin_seasonal_theme_action(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.get_active_seasonal_theme(text) to anon, authenticated;
grant execute on function public.admin_save_seasonal_theme(uuid, jsonb),
  public.admin_seasonal_theme_action(uuid, text, integer) to authenticated;

-- Pictures for seasonal themes: platform-assets/seasonal/<uuid>.<ext>, uploaded by content.manage.
-- The bucket already limits size and type (png, jpeg, webp); the server action checks the bytes too.
create policy platform_assets_seasonal_staff_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'platform-assets'
  and (storage.foldername(name))[1] = 'seasonal'
  and (select public.has_platform_permission('content.manage'))
);
