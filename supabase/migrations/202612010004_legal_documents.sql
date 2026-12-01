-- Legal documents (Điều khoản dịch vụ, Chính sách bảo mật, …): drafts, immutable published versions
-- and each user's acceptance of a specific version.
--
-- * One document per type, seeded below. scope = 'store' is reserved for store policies later; every
--   function here works on platform documents only.
-- * A version is a draft until published; from then on it can never be changed or deleted.
--   Each document has at most one draft. Version numbers are given at publish time (1, 2, 3, …).
-- * "Scheduled" and "superseded" are not stored: a published version whose effective_at is still in
--   the future is scheduled; the current version is the latest published one already in effect.
-- * A user must accept the current version when the document requires acceptance and the user has
--   not accepted a version at least as new as the latest one marked requires_reacceptance (or the
--   first published version).
-- * Acceptances are insert-only and always for auth.uid(). They come from the signup form (trigger on
--   auth.users reading the version ids the form sent) or from the acceptance page (RPC).
-- * Content is JSON — sections holding TipTap documents — never HTML. The database checks the outline
--   and size; the app validates the node tree and renders whitelisted nodes only.
-- * Nothing is published here, so no user is asked to accept anything until an admin publishes.
begin;

create function public.legal_content_is_valid(content jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  section jsonb;
  section_id text;
  seen text[] := '{}';
begin
  if content is null or jsonb_typeof(content) <> 'object' or octet_length(content::text) > 400000 then return false; end if;
  if jsonb_typeof(content -> 'sections') is distinct from 'array' or jsonb_array_length(content -> 'sections') > 60 then return false; end if;
  if content ? 'intro' and (jsonb_typeof(content -> 'intro') <> 'object' or content -> 'intro' ->> 'type' is distinct from 'doc') then return false; end if;
  for section in select value from jsonb_array_elements(content -> 'sections') loop
    if jsonb_typeof(section) <> 'object' then return false; end if;
    section_id := section ->> 'id';
    if section_id is null or char_length(section_id) > 64 or section_id !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or section_id = any (seen) then return false; end if;
    seen := seen || section_id;
    if jsonb_typeof(section -> 'title') is distinct from 'string' or char_length(btrim(section ->> 'title')) not between 1 and 200 then return false; end if;
    if jsonb_typeof(section -> 'body') is distinct from 'object' or section -> 'body' ->> 'type' is distinct from 'doc' then return false; end if;
  end loop;
  return true;
end;
$$;

create table public.legal_documents (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'platform' check (scope in ('platform', 'store')),
  store_id uuid references public.stores (id) on delete restrict,
  document_type text not null check (document_type in ('terms_of_service', 'privacy_policy', 'payment_policy', 'cookie_policy', 'theme_license')),
  slug text not null check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text not null default '' check (char_length(description) <= 500),
  requires_acceptance boolean not null default false,
  sort_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id),
  constraint legal_documents_scope_store check ((scope = 'platform') = (store_id is null))
);
create unique index legal_documents_platform_type_key on public.legal_documents (document_type) where scope = 'platform';
create unique index legal_documents_platform_slug_key on public.legal_documents (slug) where scope = 'platform';
create unique index legal_documents_store_type_key on public.legal_documents (store_id, document_type) where scope = 'store';
create unique index legal_documents_store_slug_key on public.legal_documents (store_id, slug) where scope = 'store';

create table public.legal_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.legal_documents (id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'published')),
  version_number integer check (version_number > 0),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  content jsonb not null default '{"sections": []}' check (public.legal_content_is_valid(content)),
  change_level text check (change_level in ('minor', 'major')),
  change_summary text not null default '' check (char_length(change_summary) <= 2000),
  requires_reacceptance boolean not null default false,
  effective_at timestamptz,
  published_at timestamptz,
  published_by uuid references auth.users (id),
  restored_from_version_id uuid references public.legal_document_versions (id),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now(),
  constraint legal_document_versions_document_id_key unique (document_id, id),
  constraint legal_document_versions_number_key unique (document_id, version_number),
  constraint legal_document_versions_state check (
    (status = 'draft' and version_number is null and change_level is null and effective_at is null
      and published_at is null and published_by is null and not requires_reacceptance)
    or (status = 'published' and version_number is not null and change_level is not null and effective_at is not null
      and published_at is not null and published_by is not null and effective_at >= published_at)),
  constraint legal_document_versions_reacceptance_major check (not requires_reacceptance or change_level = 'major'),
  constraint legal_document_versions_major_summary check (change_level is distinct from 'major' or char_length(btrim(change_summary)) >= 10)
);
create unique index legal_document_versions_one_draft on public.legal_document_versions (document_id) where status = 'draft';
create index legal_document_versions_in_effect on public.legal_document_versions (document_id, effective_at desc, version_number desc) where status = 'published';

create table public.legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  document_id uuid not null references public.legal_documents (id),
  version_id uuid not null,
  decision text not null check (decision in ('accepted', 'declined')),
  method text not null check (method in ('signup_form', 'acceptance_page')),
  source text not null check (char_length(source) between 1 and 200 and source like '/%'),
  session_id uuid,
  evidence jsonb not null default '{}' check (jsonb_typeof(evidence) = 'object' and octet_length(evidence::text) <= 4000),
  created_at timestamptz not null default now(),
  foreign key (document_id, version_id) references public.legal_document_versions (document_id, id)
);
create unique index legal_acceptances_once on public.legal_acceptances (user_id, version_id, decision);
create index legal_acceptances_version_idx on public.legal_acceptances (version_id, decision);
create index legal_acceptances_user_document_idx on public.legal_acceptances (user_id, document_id, created_at desc);

create table public.legal_document_events (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.legal_documents (id),
  version_id uuid references public.legal_document_versions (id) on delete set null,
  action text not null check (action in ('draft_created', 'draft_discarded', 'draft_restored', 'published',
    'document_updated', 'document_archived', 'document_reactivated')),
  actor_id uuid not null references auth.users (id),
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now()
);
create index legal_document_events_document_idx on public.legal_document_events (document_id, created_at desc);

-- Published versions and acceptances are evidence: no role may change or delete them.
create function public.protect_published_legal_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'published' then raise exception 'legal_version_immutable' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and new.document_id <> old.document_id then raise exception 'legal_version_immutable' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger protect_published_legal_version before update or delete on public.legal_document_versions
  for each row execute function public.protect_published_legal_version();

create function public.protect_legal_acceptance()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'legal_acceptance_immutable' using errcode = 'P0001';
end;
$$;
create trigger protect_legal_acceptance before update or delete on public.legal_acceptances
  for each row execute function public.protect_legal_acceptance();
create trigger protect_legal_acceptance_truncate before truncate on public.legal_acceptances
  for each statement execute function public.protect_legal_acceptance();

insert into public.legal_documents (document_type, slug, title, description, requires_acceptance, sort_order) values
  ('terms_of_service', 'dieu-khoan-dich-vu', 'Điều khoản dịch vụ', 'Quy định sử dụng nền tảng, gói dịch vụ, thanh toán phí và trách nhiệm của các bên.', true, 10),
  ('privacy_policy', 'chinh-sach-bao-mat', 'Chính sách bảo mật', 'Dữ liệu nào được thu thập, dùng để làm gì, chia sẻ với ai và quyền của bạn.', true, 20),
  ('payment_policy', 'chinh-sach-thanh-toan', 'Chính sách thanh toán', 'Phí dịch vụ, chu kỳ thanh toán, gia hạn, nâng cấp, hủy và hoàn tiền.', false, 30),
  ('cookie_policy', 'chinh-sach-cookie', 'Chính sách cookie', 'Cookie và bộ nhớ trình duyệt mà nền tảng sử dụng.', false, 40),
  ('theme_license', 'giay-phep-giao-dien', 'Giấy phép sử dụng giao diện', 'Quyền sử dụng, chỉnh sửa và giới hạn của giao diện mua trên nền tảng.', false, 50);

-- Internal helpers (no EXECUTE for API roles; called from the SECURITY DEFINER functions below).

create function public.legal_admin_guard()
returns uuid language plpgsql stable set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or public.is_platform_admin() is not true or public.growdesk_session_is_active() is not true then
    raise exception 'legal_admin_required' using errcode = '42501';
  end if;
  return actor;
end;
$$;

create function public.legal_current_version_id(target_document uuid)
returns uuid language sql stable set search_path = '' as $$
  select v.id from public.legal_document_versions v
  where v.document_id = target_document and v.status = 'published' and v.effective_at <= now()
  order by v.effective_at desc, v.version_number desc
  limit 1;
$$;

-- The oldest version number a user's acceptance must reach: the latest version in effect that asked
-- for re-acceptance, or the first published version. Null while nothing is in effect.
create function public.legal_required_version_number(target_document uuid)
returns integer language sql stable set search_path = '' as $$
  select max(v.version_number) from public.legal_document_versions v
  where v.document_id = target_document and v.status = 'published' and v.effective_at <= now()
    and (v.requires_reacceptance or v.version_number = (
      select min(f.version_number) from public.legal_document_versions f
      where f.document_id = target_document and f.status = 'published'));
$$;

create function public.legal_pending_versions(target_user uuid)
returns table (document_id uuid, document_type text, slug text, title text, version_id uuid, version_number integer,
  effective_at timestamptz, change_level text, change_summary text)
language sql stable set search_path = '' as $$
  select d.id, d.document_type, d.slug, v.title, v.id, v.version_number, v.effective_at, v.change_level, v.change_summary
  from public.legal_documents d
  cross join lateral (select public.legal_required_version_number(d.id) as required, public.legal_current_version_id(d.id) as current_id) r
  join public.legal_document_versions v on v.id = r.current_id
  where d.scope = 'platform' and d.status = 'active' and d.requires_acceptance and r.required is not null
    and not exists (
      select 1 from public.legal_acceptances a
      join public.legal_document_versions av on av.id = a.version_id
      where a.user_id = target_user and a.document_id = d.id and a.decision = 'accepted' and av.version_number >= r.required)
  order by d.sort_order;
$$;

-- Admin: drafts, publishing, restoring and document settings.

create function public.admin_save_legal_draft(target_document uuid, draft_title text, draft_content jsonb,
  expected_updated_at timestamptz default null)
returns table (version_id uuid, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.legal_admin_guard();
  doc public.legal_documents%rowtype;
  draft public.legal_document_versions%rowtype;
begin
  select * into doc from public.legal_documents d where d.id = target_document and d.scope = 'platform' for update;
  if not found then raise exception 'legal_document_not_found' using errcode = 'P0002'; end if;
  if doc.status <> 'active' then raise exception 'legal_document_archived' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(draft_title, ''))) not between 3 and 160 then raise exception 'legal_invalid_title' using errcode = '22023'; end if;
  if not public.legal_content_is_valid(draft_content) then raise exception 'legal_invalid_content' using errcode = '22023'; end if;

  select * into draft from public.legal_document_versions v where v.document_id = doc.id and v.status = 'draft';
  if found then
    -- Two admins (or two tabs) must not silently overwrite each other's draft.
    if expected_updated_at is distinct from draft.updated_at then raise exception 'legal_draft_conflict' using errcode = '40001'; end if;
    update public.legal_document_versions v
      set title = btrim(draft_title), content = draft_content, updated_by = actor, updated_at = now()
      where v.id = draft.id returning * into draft;
  else
    if expected_updated_at is not null then raise exception 'legal_draft_conflict' using errcode = '40001'; end if;
    insert into public.legal_document_versions (document_id, title, content, created_by, updated_by)
      values (doc.id, btrim(draft_title), draft_content, actor, actor) returning * into draft;
    insert into public.legal_document_events (document_id, version_id, action, actor_id)
      values (doc.id, draft.id, 'draft_created', actor);
  end if;
  return query select draft.id, draft.updated_at;
end;
$$;

create function public.admin_discard_legal_draft(target_document uuid, expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.legal_admin_guard();
  draft public.legal_document_versions%rowtype;
begin
  perform 1 from public.legal_documents d where d.id = target_document and d.scope = 'platform' for update;
  if not found then raise exception 'legal_document_not_found' using errcode = 'P0002'; end if;
  select * into draft from public.legal_document_versions v where v.document_id = target_document and v.status = 'draft';
  if not found then raise exception 'legal_no_draft' using errcode = 'P0002'; end if;
  if expected_updated_at is distinct from draft.updated_at then raise exception 'legal_draft_conflict' using errcode = '40001'; end if;
  insert into public.legal_document_events (document_id, version_id, action, actor_id, detail)
    values (target_document, null, 'draft_discarded', actor, jsonb_build_object('draft_id', draft.id));
  delete from public.legal_document_versions v where v.id = draft.id;
end;
$$;

-- Copies a published version into a new draft; the published version itself is untouched.
create function public.admin_restore_legal_version(source_version uuid)
returns table (version_id uuid, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.legal_admin_guard();
  source public.legal_document_versions%rowtype;
  draft public.legal_document_versions%rowtype;
begin
  select v.* into source from public.legal_document_versions v
    join public.legal_documents d on d.id = v.document_id
    where v.id = source_version and v.status = 'published' and d.scope = 'platform';
  if not found then raise exception 'legal_version_not_found' using errcode = 'P0002'; end if;
  perform 1 from public.legal_documents d where d.id = source.document_id and d.status = 'active' for update;
  if not found then raise exception 'legal_document_archived' using errcode = 'P0001'; end if;
  if exists (select 1 from public.legal_document_versions v where v.document_id = source.document_id and v.status = 'draft') then
    raise exception 'legal_draft_exists' using errcode = 'P0001';
  end if;
  insert into public.legal_document_versions (document_id, title, content, restored_from_version_id, created_by, updated_by)
    values (source.document_id, source.title, source.content, source.id, actor, actor) returning * into draft;
  insert into public.legal_document_events (document_id, version_id, action, actor_id, detail)
    values (source.document_id, draft.id, 'draft_restored', actor, jsonb_build_object('from_version', source.version_number));
  return query select draft.id, draft.updated_at;
end;
$$;

create function public.admin_publish_legal_draft(target_document uuid, expected_updated_at timestamptz,
  level text, summary text, reacceptance boolean, starts_at timestamptz default null)
returns table (version_id uuid, version_number integer, effective_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.legal_admin_guard();
  draft public.legal_document_versions%rowtype;
  effective timestamptz := coalesce(starts_at, now());
  last_effective timestamptz;
  last_number integer;
begin
  perform 1 from public.legal_documents d where d.id = target_document and d.scope = 'platform' for update;
  if not found then raise exception 'legal_document_not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.legal_documents d where d.id = target_document and d.status <> 'active') then
    raise exception 'legal_document_archived' using errcode = 'P0001';
  end if;
  select * into draft from public.legal_document_versions v where v.document_id = target_document and v.status = 'draft';
  if not found then raise exception 'legal_no_draft' using errcode = 'P0002'; end if;
  if expected_updated_at is distinct from draft.updated_at then raise exception 'legal_draft_conflict' using errcode = '40001'; end if;
  if jsonb_array_length(draft.content -> 'sections') = 0 then raise exception 'legal_empty_content' using errcode = '22023'; end if;
  if level is null or level not in ('minor', 'major') then raise exception 'legal_invalid_change_level' using errcode = '22023'; end if;
  if coalesce(reacceptance, false) and level <> 'major' then raise exception 'legal_reacceptance_requires_major' using errcode = '22023'; end if;
  if level = 'major' and char_length(btrim(coalesce(summary, ''))) < 10 then raise exception 'legal_change_summary_required' using errcode = '22023'; end if;
  if char_length(coalesce(summary, '')) > 2000 then raise exception 'legal_change_summary_too_long' using errcode = '22023'; end if;
  -- No back-dating; a few minutes of clock skew between the admin's browser and the server is tolerated.
  if effective < now() - interval '5 minutes' then raise exception 'legal_effective_in_past' using errcode = '22023'; end if;
  if effective > now() + interval '1 year' then raise exception 'legal_effective_too_far' using errcode = '22023'; end if;
  effective := greatest(effective, now());

  select max(v.effective_at), max(v.version_number) into last_effective, last_number
    from public.legal_document_versions v where v.document_id = target_document and v.status = 'published';
  -- Effective dates follow version numbers, so "current version" is never ambiguous.
  if last_effective is not null and effective < last_effective then
    raise exception 'legal_effective_before_previous' using errcode = '22023';
  end if;

  update public.legal_document_versions v set
    status = 'published', version_number = coalesce(last_number, 0) + 1, change_level = level,
    change_summary = btrim(coalesce(summary, '')), requires_reacceptance = coalesce(reacceptance, false),
    effective_at = effective, published_at = now(), published_by = actor, updated_by = actor, updated_at = now()
    where v.id = draft.id returning * into draft;
  update public.legal_documents d set updated_at = now(), updated_by = actor where d.id = target_document;
  insert into public.legal_document_events (document_id, version_id, action, actor_id, detail)
    values (target_document, draft.id, 'published', actor, jsonb_build_object(
      'version_number', draft.version_number, 'change_level', draft.change_level,
      'requires_reacceptance', draft.requires_reacceptance, 'effective_at', draft.effective_at));
  return query select draft.id, draft.version_number, draft.effective_at;
end;
$$;

create function public.admin_update_legal_document(target_document uuid, new_title text, new_description text,
  new_requires_acceptance boolean, new_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.legal_admin_guard();
  doc public.legal_documents%rowtype;
begin
  select * into doc from public.legal_documents d where d.id = target_document and d.scope = 'platform' for update;
  if not found then raise exception 'legal_document_not_found' using errcode = 'P0002'; end if;
  if char_length(btrim(coalesce(new_title, ''))) not between 3 and 160 then raise exception 'legal_invalid_title' using errcode = '22023'; end if;
  if char_length(coalesce(new_description, '')) > 500 then raise exception 'legal_invalid_description' using errcode = '22023'; end if;
  if new_status is null or new_status not in ('active', 'archived') or new_requires_acceptance is null then
    raise exception 'legal_invalid_document' using errcode = '22023';
  end if;
  update public.legal_documents d set title = btrim(new_title), description = btrim(coalesce(new_description, '')),
    requires_acceptance = new_requires_acceptance, status = new_status, updated_at = now(), updated_by = actor
    where d.id = doc.id;
  insert into public.legal_document_events (document_id, action, actor_id, detail)
    values (doc.id,
      case when new_status <> doc.status then (case when new_status = 'archived' then 'document_archived' else 'document_reactivated' end)
        else 'document_updated' end,
      actor,
      jsonb_build_object('title', btrim(new_title), 'requires_acceptance', new_requires_acceptance, 'status', new_status));
end;
$$;

-- Users: what they still have to accept, and recording their decision.

create function public.my_pending_legal_versions()
returns table (document_id uuid, document_type text, slug text, title text, version_id uuid, version_number integer,
  effective_at timestamptz, change_level text, change_summary text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  return query select * from public.legal_pending_versions(auth.uid());
end;
$$;

create function public.record_legal_decision(requested_versions uuid[], requested_decision text, request_source text,
  request_evidence jsonb default '{}')
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  session_key uuid;
  target uuid;
  target_document uuid;
  added integer;
  recorded integer := 0;
begin
  if actor is null or public.growdesk_session_is_active() is not true then
    raise exception 'legal_session_required' using errcode = '42501';
  end if;
  if requested_decision is null or requested_decision not in ('accepted', 'declined') then
    raise exception 'legal_invalid_decision' using errcode = '22023';
  end if;
  if requested_versions is null or cardinality(requested_versions) not between 1 and 10 then
    raise exception 'legal_invalid_versions' using errcode = '22023';
  end if;
  if request_source is null or char_length(request_source) not between 1 and 200 or request_source not like '/%' then
    raise exception 'legal_invalid_source' using errcode = '22023';
  end if;
  begin
    session_key := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  exception when invalid_text_representation then
    session_key := null;
  end;

  foreach target in array requested_versions loop
    -- Only the version currently in effect can be accepted: not a draft, an old or a scheduled one.
    select d.id into target_document from public.legal_documents d
      where d.scope = 'platform' and d.status = 'active' and public.legal_current_version_id(d.id) = target;
    if not found then raise exception 'legal_version_not_current' using errcode = 'P0001'; end if;
    insert into public.legal_acceptances (user_id, document_id, version_id, decision, method, source, session_id, evidence)
      values (actor, target_document, target, requested_decision, 'acceptance_page', request_source, session_key,
        coalesce(request_evidence, '{}'))
      on conflict (user_id, version_id, decision) do nothing;
    get diagnostics added = row_count;
    recorded := recorded + added;
  end loop;
  return recorded;
end;
$$;

-- Signup: the form sends {"legal_acceptance": {"version_ids": [...], "statement": "...", "client_time": "..."}}
-- in the user metadata after the person ticks the (unticked by default) checkbox. Only versions in
-- effect are recorded. A malformed request never blocks signup: the acceptance page asks again.
create function public.record_signup_legal_acceptance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  requested jsonb := new.raw_user_meta_data -> 'legal_acceptance';
  target uuid;
  target_document uuid;
begin
  if jsonb_typeof(requested) is distinct from 'object' or jsonb_typeof(requested -> 'version_ids') is distinct from 'array' then
    return new;
  end if;
  begin
    for target in
      select (e.value #>> '{}')::uuid from jsonb_array_elements(requested -> 'version_ids') with ordinality as e(value, idx)
      where e.idx <= 10
    loop
      select d.id into target_document from public.legal_documents d
        where d.scope = 'platform' and d.status = 'active' and public.legal_current_version_id(d.id) = target;
      if found then
        insert into public.legal_acceptances (user_id, document_id, version_id, decision, method, source, evidence)
          values (new.id, target_document, target, 'accepted', 'signup_form', '/login', jsonb_build_object(
            'statement', left(requested ->> 'statement', 300), 'client_time', left(requested ->> 'client_time', 40)))
          on conflict (user_id, version_id, decision) do nothing;
      end if;
    end loop;
  exception when others then
    raise warning 'record_signup_legal_acceptance skipped for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
create trigger auth_user_created_legal_acceptance after insert on auth.users
  for each row execute function public.record_signup_legal_acceptance();

-- Public pages: documents in effect, and a document's current (or an older published) version.

create function public.legal_public_documents()
returns table (document_type text, slug text, title text, description text, version_number integer,
  effective_at timestamptz, upcoming_effective_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.document_type, d.slug, v.title, d.description, v.version_number, v.effective_at,
    (select min(n.effective_at) from public.legal_document_versions n
      where n.document_id = d.id and n.status = 'published' and n.effective_at > now())
  from public.legal_documents d
  join public.legal_document_versions v on v.id = public.legal_current_version_id(d.id)
  where d.scope = 'platform' and d.status = 'active'
  order by d.sort_order;
$$;

create function public.legal_public_document(requested_slug text, requested_version integer default null)
returns table (document_type text, slug text, title text, version_id uuid, version_number integer, content jsonb,
  change_summary text, effective_at timestamptz, published_at timestamptz, current_version_number integer,
  upcoming_effective_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with doc as (
    select d.*, public.legal_current_version_id(d.id) as current_id from public.legal_documents d
    where d.scope = 'platform' and d.status = 'active' and d.slug = requested_slug
  )
  select doc.document_type, doc.slug, v.title, v.id, v.version_number, v.content, v.change_summary, v.effective_at,
    v.published_at, c.version_number,
    (select min(n.effective_at) from public.legal_document_versions n
      where n.document_id = doc.id and n.status = 'published' and n.effective_at > now())
  from doc
  join public.legal_document_versions c on c.id = doc.current_id
  join public.legal_document_versions v on v.document_id = doc.id and v.status = 'published' and v.effective_at <= now()
  where (requested_version is null and v.id = doc.current_id) or v.version_number = requested_version;
$$;

-- Privileges: tables are read through RLS only; every write goes through the functions above.
alter table public.legal_documents enable row level security;
alter table public.legal_document_versions enable row level security;
alter table public.legal_acceptances enable row level security;
alter table public.legal_document_events enable row level security;

revoke all on public.legal_documents, public.legal_document_versions, public.legal_acceptances,
  public.legal_document_events from public, anon, authenticated, service_role;
grant select on public.legal_documents, public.legal_document_versions, public.legal_acceptances,
  public.legal_document_events to authenticated, service_role;

create policy legal_documents_admin_read on public.legal_documents for select to authenticated
  using ((select public.is_platform_admin()) and (select public.growdesk_session_is_active()));
create policy legal_document_versions_admin_read on public.legal_document_versions for select to authenticated
  using ((select public.is_platform_admin()) and (select public.growdesk_session_is_active()));
create policy legal_document_events_admin_read on public.legal_document_events for select to authenticated
  using ((select public.is_platform_admin()) and (select public.growdesk_session_is_active()));
create policy legal_acceptances_own_or_admin_read on public.legal_acceptances for select to authenticated
  using ((user_id = (select auth.uid()) or (select public.is_platform_admin())) and (select public.growdesk_session_is_active()));

revoke all on function public.legal_content_is_valid(jsonb), public.protect_published_legal_version(),
  public.protect_legal_acceptance(), public.legal_admin_guard(), public.legal_current_version_id(uuid),
  public.legal_required_version_number(uuid), public.legal_pending_versions(uuid),
  public.admin_save_legal_draft(uuid, text, jsonb, timestamptz), public.admin_discard_legal_draft(uuid, timestamptz),
  public.admin_restore_legal_version(uuid), public.admin_publish_legal_draft(uuid, timestamptz, text, text, boolean, timestamptz),
  public.admin_update_legal_document(uuid, text, text, boolean, text), public.my_pending_legal_versions(),
  public.record_legal_decision(uuid[], text, text, jsonb), public.record_signup_legal_acceptance(),
  public.legal_public_documents(), public.legal_public_document(text, integer)
  from public, anon, authenticated, service_role;

grant execute on function public.legal_content_is_valid(jsonb) to authenticated;
grant execute on function public.admin_save_legal_draft(uuid, text, jsonb, timestamptz), public.admin_discard_legal_draft(uuid, timestamptz),
  public.admin_restore_legal_version(uuid), public.admin_publish_legal_draft(uuid, timestamptz, text, text, boolean, timestamptz),
  public.admin_update_legal_document(uuid, text, text, boolean, text), public.my_pending_legal_versions(),
  public.record_legal_decision(uuid[], text, text, jsonb) to authenticated;
grant execute on function public.legal_public_documents(), public.legal_public_document(text, integer) to anon, authenticated;

commit;

-- Rollback, only while no real acceptance has been recorded (acceptances are legal evidence):
-- begin;
-- drop trigger auth_user_created_legal_acceptance on auth.users;
-- drop function public.record_signup_legal_acceptance(), public.legal_public_document(text, integer),
--   public.legal_public_documents(), public.record_legal_decision(uuid[], text, text, jsonb),
--   public.my_pending_legal_versions(), public.admin_update_legal_document(uuid, text, text, boolean, text),
--   public.admin_publish_legal_draft(uuid, timestamptz, text, text, boolean, timestamptz),
--   public.admin_restore_legal_version(uuid), public.admin_discard_legal_draft(uuid, timestamptz),
--   public.admin_save_legal_draft(uuid, text, jsonb, timestamptz), public.legal_pending_versions(uuid),
--   public.legal_required_version_number(uuid), public.legal_current_version_id(uuid), public.legal_admin_guard();
-- drop table public.legal_document_events, public.legal_acceptances, public.legal_document_versions, public.legal_documents;
-- drop function public.protect_legal_acceptance(), public.protect_published_legal_version(), public.legal_content_is_valid(jsonb);
-- commit;
