begin;

create table public.store_theme_staff_permissions (
 store_id uuid not null, user_id uuid not null,
 permissions text[] not null check (permissions <@ array['view','install','customize','pages','settings','publish','versions','licenses']::text[]),
 primary key(store_id,user_id),
 foreign key(store_id,user_id) references public.store_members(store_id,user_id) on delete cascade
);
alter table public.store_theme_staff_permissions enable row level security;
revoke all on public.store_theme_staff_permissions from public,anon,authenticated;
grant select on public.store_theme_staff_permissions to authenticated;
create policy theme_staff_permissions_read on public.store_theme_staff_permissions for select to authenticated
 using(public.growdesk_session_is_active() and (user_id=auth.uid() or public.has_store_role(store_id,array['owner']::public.store_member_role[])));

create function public.store_theme_can(shop uuid, capability text) returns boolean
language sql stable security definer set search_path='' as $$
 select public.growdesk_session_is_active() and (
 public.has_store_role(shop,array['owner']::public.store_member_role[]) or
 (public.has_store_role(shop,array['staff']::public.store_member_role[]) and exists(
 select from public.store_theme_staff_permissions p where p.store_id=shop and p.user_id=auth.uid()
 and 'view'=any(p.permissions) and (capability=any(p.permissions) or
 (capability in ('pages','settings') and 'customize'=any(p.permissions))))));
$$;
create function public.require_store_theme_permission(shop uuid, capability text) returns void
language plpgsql stable security definer set search_path='' as $$begin
 if public.store_theme_can(shop,capability) is not true then raise exception 'not authorized' using errcode='42501'; end if;
end$$;
create function public.set_store_theme_staff_permissions(shop uuid, member_id uuid, capabilities text[]) returns void
language plpgsql security definer set search_path='' as $$begin
 perform public.theme_owner_required(shop);
 perform 1 from public.store_members where store_id=shop and user_id=member_id and role='staff' for update;
 if not found then raise exception 'invalid membership' using errcode='42501'; end if;
 insert into public.store_theme_staff_permissions values(shop,member_id,capabilities)
 on conflict(store_id,user_id) do update set permissions=excluded.permissions;
end$$;

alter table public.storefront_store_theme add column activated_at timestamptz, add column published_at timestamptz, add column updated_by uuid;
create function public.mark_store_theme_change() returns trigger language plpgsql set search_path='' as $$
begin
 new.updated_by:=auth.uid();
 if new.is_active and (tg_op='INSERT' or not old.is_active) then new.activated_at:=now(); end if;
 if tg_op='UPDATE' and new.published is distinct from old.published then new.published_at:=now(); end if;
 return new;
end$$;
create trigger mark_store_theme_change before insert or update on public.storefront_store_theme for each row execute function public.mark_store_theme_change();
revoke all on function public.mark_store_theme_change() from public,anon,authenticated;

create table public.store_theme_config_history (
 id bigint generated always as identity primary key, store_id uuid not null,theme_id uuid not null,version_id uuid not null,
 revision integer not null, manifest jsonb not null, event text not null, note text check(length(note)<=500), actor uuid, created_at timestamptz not null default now(),
 foreign key(store_id,theme_id) references public.storefront_store_theme(store_id,theme_id) on delete cascade,
 foreign key(theme_id,version_id) references public.storefront_theme_versions(theme_id,id)
);
create index store_config_history_recent on public.store_theme_config_history(store_id,id desc);
alter table public.store_theme_config_history enable row level security;
revoke all on public.store_theme_config_history from public,anon,authenticated;
grant select on public.store_theme_config_history to authenticated;
create policy store_config_history_read on public.store_theme_config_history for select to authenticated using(public.store_theme_can(store_id,'versions'));
create policy theme_configuration_staff_read on public.storefront_store_theme for select to authenticated using(public.store_theme_can(store_id,'view'));
create policy theme_license_staff_read on public.storefront_theme_licenses for select to authenticated using(public.store_theme_can(store_id,'licenses'));
create policy theme_purchase_staff_read on public.storefront_theme_purchases for select to authenticated using(public.store_theme_can(store_id,'licenses'));

create function public.record_store_theme_configuration() returns trigger language plpgsql security definer set search_path='' as $$
declare action text; snapshot jsonb;
begin
 if tg_op='INSERT' then action:='activated';
 elsif new.is_active is distinct from old.is_active then action:=case when new.is_active then 'activated' else 'deactivated' end;
 elsif new.version_id<>old.version_id then action:='version';
 elsif new.published is distinct from old.published then action:='published';
 else return new; end if;
 select coalesce(new.published,v.manifest) into snapshot from public.storefront_theme_versions v where v.id=new.version_id;
 insert into public.store_theme_config_history(store_id,theme_id,version_id,revision,manifest,event,actor)
 values(new.store_id,new.theme_id,new.version_id,new.revision,snapshot,action,auth.uid());
 return new;
end$$;
create trigger store_theme_configuration_change after insert or update on public.storefront_store_theme
for each row execute function public.record_store_theme_configuration();

-- Preserve the effective configuration of installations predating history.
insert into public.store_theme_config_history(store_id,theme_id,version_id,revision,manifest,event)
select a.store_id,a.theme_id,a.version_id,a.revision,coalesce(a.published,v.manifest),'baseline'
from public.storefront_store_theme a join public.storefront_theme_versions v on v.id=a.version_id;

create function public.restore_store_theme_configuration(shop uuid,theme uuid,snapshot_id bigint,expected_revision integer)
returns void language plpgsql security definer set search_path='' as $$
declare snapshot public.store_theme_config_history; installation public.storefront_store_theme;
begin
 perform public.require_store_theme_permission(shop,'versions');
 perform 1 from public.stores where id=shop for update;
 select * into installation from public.storefront_store_theme where store_id=shop and theme_id=theme and is_active for update;
 if not found or installation.revision is distinct from expected_revision then raise exception 'installation changed' using errcode='40001'; end if;
 select * into snapshot from public.store_theme_config_history where id=snapshot_id and store_id=shop and theme_id=theme;
 if not found or not exists(select from public.storefront_theme_licenses l join public.storefront_theme_versions v on v.id=installation.version_id
 where l.store_id=shop and l.theme_id=theme and l.revoked_at is null and public.theme_store_family(shop)=any(v.families)) then
 raise exception 'snapshot unavailable' using errcode='42501'; end if;
 if snapshot.version_id<>installation.version_id then
   select public.merge_store_theme_config(previous.manifest,snapshot.manifest,current_version.manifest)
   into snapshot.manifest from public.storefront_theme_versions previous,public.storefront_theme_versions current_version
   where previous.id=snapshot.version_id and current_version.id=installation.version_id;
 end if;
 update public.storefront_store_theme set draft=snapshot.manifest,revision=revision+1,updated_at=now() where store_id=shop and theme_id=theme;
 insert into public.store_theme_config_history(store_id,theme_id,version_id,revision,manifest,event,actor)
 values(shop,theme,installation.version_id,installation.revision+1,snapshot.manifest,'restored',auth.uid());
end$$;
revoke all on function public.store_theme_can(uuid,text),public.require_store_theme_permission(uuid,text),
 public.set_store_theme_staff_permissions(uuid,uuid,text[]),public.record_store_theme_configuration(),public.restore_store_theme_configuration(uuid,uuid,bigint,integer) from public,anon,authenticated;
grant execute on function public.store_theme_can(uuid,text),public.set_store_theme_staff_permissions(uuid,uuid,text[]),public.restore_store_theme_configuration(uuid,uuid,bigint,integer) to authenticated;


create or replace function public.list_store_themes(shop uuid)
returns table(id uuid,name text,description text,primary_family text,compatible_families text[],preview_url text,
 price_vnd integer,release_id uuid,version text,manifest jsonb,licensed boolean,owned_version uuid,
 purchase_id uuid,transfer_code text,purchase_amount integer,purchases bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
 perform public.require_store_theme_permission(shop,'view');
 return query
 select t.id,v.name,v.description,v.primary_family,v.families,v.preview_url,v.price_vnd,v.id,v.version,v.manifest,
        l.store_id is not null and l.revoked_at is null,l.version_id,p.id,p.transfer_code,p.amount_vnd,
        (select count(*) from public.storefront_theme_purchases completed where completed.theme_id=t.id and completed.confirmed_at is not null)
 from public.storefront_template_catalog t
 left join public.storefront_theme_licenses l on l.theme_id=t.id and l.store_id=shop
 left join public.storefront_theme_purchases p on p.theme_id=t.id and p.store_id=shop and p.confirmed_at is null and (public.store_theme_can(shop,'install') or public.store_theme_can(shop,'licenses'))
 left join public.storefront_store_theme a on a.store_id=shop and a.theme_id=t.id
 join lateral (
   select r.* from public.storefront_theme_versions r where r.theme_id=t.id
     and (case when l.store_id is not null and l.revoked_at is null then r.id=coalesce(a.version_id,l.version_id)
       when p.id is not null then r.id=p.version_id else t.lifecycle='published' and t.is_enabled and (select policy.marketplace_open from public.storefront_theme_policy policy where policy.id) end)
   order by r.release_no desc limit 1
 ) v on true
 where public.theme_store_family(shop)=any(v.families) and (l.store_id is null or l.revoked_at is null)
 order by v.release_no desc, t.id;
end;
$$;

create or replace function public.claim_store_theme(shop uuid, theme uuid, release uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare item public.storefront_theme_versions%rowtype; result uuid; status text;
begin
 perform public.require_store_theme_permission(shop,'install');
 select lifecycle into status from public.storefront_template_catalog where id=theme and is_enabled for update;
 if status is distinct from 'published' or not coalesce((select marketplace_open from public.storefront_theme_policy where id),false) then raise exception 'theme unavailable' using errcode='22023'; end if;
 select * into item from public.storefront_theme_versions where theme_id=theme order by release_no desc limit 1;
 if not found or item.id is distinct from release or not coalesce(public.theme_store_family(shop)=any(item.families),false) then
   raise exception 'release unavailable' using errcode='22023';
 end if;
 if exists(select 1 from public.storefront_theme_licenses where store_id=shop and theme_id=theme) then return null; end if;
 select id into result from public.storefront_theme_purchases where store_id=shop and theme_id=theme;
 if found then return result; end if;
 if item.price_vnd=0 then
   insert into public.storefront_theme_licenses(store_id,theme_id,version_id) values(shop,theme,item.id);
   return null;
 end if;
 insert into public.storefront_theme_purchases(store_id,theme_id,version_id,amount_vnd,created_by)
 values(shop,theme,item.id,item.price_vnd,auth.uid()) returning id into result;
 return result;
end;
$$;

create or replace function public.activate_store_theme(shop uuid, theme uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare licensed uuid;
begin
 perform public.require_store_theme_permission(shop,'install');
 perform 1 from public.stores where id=shop for update;
 select l.version_id into licensed from public.storefront_theme_licenses l join public.storefront_theme_versions r on r.id=l.version_id
 left join public.storefront_store_theme a on a.store_id=shop and a.theme_id=l.theme_id
 left join public.storefront_theme_versions selected on selected.id=a.version_id
 where l.store_id=shop and l.theme_id=theme and l.revoked_at is null and public.theme_store_family(shop)=any(coalesce(selected.families,r.families))
 for update of l;
 if not found then raise exception 'license unavailable' using errcode='42501'; end if;
 update public.storefront_store_theme set is_active=false where store_id=shop and theme_id <> theme and is_active;
 insert into public.storefront_store_theme(store_id,theme_id,version_id) values(shop,theme,licensed)
 on conflict(store_id,theme_id) do update set is_active=true,updated_at=now();
end;
$$;

create or replace function public.list_licensed_theme_versions(shop uuid, theme uuid)
returns table(id uuid,version text)
language plpgsql stable security definer set search_path = '' as $$
begin
 perform public.require_store_theme_permission(shop,'view');
 return query select r.id,r.version from public.storefront_theme_versions r
 where r.theme_id=theme and public.theme_store_family(shop)=any(r.families)
   and exists(select 1 from public.storefront_theme_licenses l where l.store_id=shop and l.theme_id=theme and l.revoked_at is null)
 order by r.release_no desc;
end;
$$;

create or replace function public.apply_store_theme_release(shop uuid, theme uuid, release uuid, expected_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  installation public.storefront_store_theme%rowtype;
  old_release public.storefront_theme_versions%rowtype;
  next_release public.storefront_theme_versions%rowtype;
  merged_draft jsonb; merged_public jsonb;
  result text := 'success'; reason text; operation text := 'update';
  started timestamptz := clock_timestamp();
begin
  perform public.require_store_theme_permission(shop,'install');
  perform 1 from public.stores where id=shop for update;
  select * into installation from public.storefront_store_theme where store_id=shop and theme_id=theme and is_active for update;
  if not found then raise exception 'installation unavailable' using errcode='42501'; end if;
  perform 1 from public.storefront_theme_licenses l where l.store_id=shop and l.theme_id=theme and l.revoked_at is null for share;
  if not found then raise exception 'installation unavailable' using errcode='42501'; end if;
  select * into next_release from public.storefront_theme_versions r where r.id=release and r.theme_id=theme;
  if not found then raise exception 'release unavailable' using errcode='42501'; end if;
  select * into strict old_release from public.storefront_theme_versions where id=installation.version_id;
  if old_release.id=next_release.id then return jsonb_build_object('status','success','unchanged',true); end if;
  if next_release.release_no<old_release.release_no then operation := 'rollback'; end if;
  if installation.revision is distinct from expected_revision then
    result := 'conflict'; reason := 'revision';
  elsif not (public.theme_store_family(shop)=any(next_release.families)) then
    result := 'incompatible'; reason := 'industry';
  else
    begin
      if installation.draft is not null then merged_draft := public.merge_store_theme_config(old_release.manifest,installation.draft,next_release.manifest); end if;
      if installation.published is not null then merged_public := public.merge_store_theme_config(old_release.manifest,installation.published,next_release.manifest); end if;
      if (merged_draft is not null and public.theme_manifest_valid(merged_draft) is not true)
        or (merged_public is not null and public.theme_manifest_valid(merged_public) is not true) then
        raise exception 'merged theme is incompatible' using errcode='PT422',detail='/manifest';
      end if;
      update public.storefront_store_theme a set version_id=release,draft=merged_draft,published=merged_public,
        revision=a.revision+1,updated_at=now() where a.store_id=shop and a.theme_id=theme;
    exception
      when sqlstate 'PT422' then
        get stacked diagnostics reason=PG_EXCEPTION_DETAIL;
        result := 'incompatible';
      when check_violation or sqlstate 'PT409' then
        result := 'failed'; reason := 'theme_policy';
    end;
  end if;
  insert into public.storefront_theme_version_events(theme_id,store_id,source_version_id,target_version_id,actor,operation,status,issue,started_at)
  values(theme,shop,old_release.id,next_release.id,auth.uid(),operation,result,left(reason,500),started);
  return jsonb_build_object('status',result,'issue',left(reason,500));
end;
$$;

create or replace function public.save_store_theme(shop uuid, theme uuid, expected_revision integer, config jsonb, operation text)
returns void language plpgsql security definer set search_path = '' as $$
declare previous_config jsonb; draft_to_publish jsonb;
begin
 if operation='draft' then
   perform public.require_store_theme_permission(shop,'view');
   if public.store_theme_can(shop,'pages') is not true and public.store_theme_can(shop,'settings') is not true then raise exception 'draft denied' using errcode='42501'; end if;
   select coalesce(a.draft,a.published,v.manifest) into previous_config from public.storefront_store_theme a
    join public.storefront_theme_versions v on v.id=a.version_id where a.store_id=shop and a.theme_id=theme;
   if previous_config->'pages' is distinct from config->'pages' then perform public.require_store_theme_permission(shop,'pages'); end if;
   if (previous_config-'pages'-'schemaVersion') is distinct from (config-'pages'-'schemaVersion') then perform public.require_store_theme_permission(shop,'settings'); end if;
 elsif operation='publish' or operation='reset' then perform public.require_store_theme_permission(shop,'publish');
 else perform public.require_store_theme_permission(shop,'install'); end if;
 if operation is null or operation not in ('draft','publish','reset','deactivate')
   or (operation='draft' and public.theme_manifest_valid(config) is not true) then raise exception 'invalid configuration' using errcode='22023'; end if;
 perform 1 from public.stores where id=shop for update;
 if operation='publish' then
   select a.draft into draft_to_publish from public.storefront_store_theme a where a.store_id=shop and a.theme_id=theme and a.is_active;
   if draft_to_publish is null or public.theme_manifest_valid(draft_to_publish) is not true or public.theme_missing_release_assets(draft_to_publish)>0 then
     raise exception 'invalid draft or missing asset' using errcode='22023';
   end if;
   if (select count(*) from jsonb_array_elements(coalesce(draft_to_publish->'pages','[]'::jsonb)) p where p->>'kind'='custom')
      >(select max_custom_pages from public.storefront_theme_policy where id) then raise exception 'custom page limit exceeded' using errcode='22023'; end if;
 end if;
 update public.storefront_store_theme a set
   draft=case when operation='reset' then null when operation='draft' then config else a.draft end,
   published=case when operation='reset' then null when operation='publish' then a.draft else a.published end,
   is_active=operation <> 'deactivate',
   revision=a.revision+1, updated_at=now()
 where a.store_id=shop and a.theme_id=theme and a.is_active and a.revision=expected_revision and (operation <> 'publish' or a.draft is not null)
 and (operation='deactivate' or exists (select 1 from public.storefront_theme_licenses l join public.storefront_theme_versions r on r.id=a.version_id
   where l.store_id=a.store_id and l.theme_id=a.theme_id and l.revoked_at is null and public.theme_store_family(shop)=any(r.families)));
 if not found then raise exception 'store theme changed' using errcode='40001'; end if;
end;
$$;

create function public.publish_store_theme_configuration(shop uuid,theme uuid,expected_revision integer,release_note text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if length(release_note)>500 then raise exception 'note too long' using errcode='22023'; end if;
 perform public.save_store_theme(shop,theme,expected_revision,null,'publish');
 update public.store_theme_config_history h set note=nullif(trim(release_note),'')
 where h.store_id=shop and h.theme_id=theme and h.revision=expected_revision+1 and h.event='published';
 if not found then
 insert into public.store_theme_config_history(store_id,theme_id,version_id,revision,manifest,event,note,actor)
 select a.store_id,a.theme_id,a.version_id,a.revision,a.published,'published',nullif(trim(release_note),''),auth.uid()
 from public.storefront_store_theme a where a.store_id=shop and a.theme_id=theme;
 end if;
end$$;
revoke all on function public.publish_store_theme_configuration(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.publish_store_theme_configuration(uuid,uuid,integer,text) to authenticated;
create or replace function public.theme_manifest_v1_valid(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare keys_count integer; options jsonb; grid jsonb;
begin
  if jsonb_typeof(value) is distinct from 'object' then return false; end if;
  select count(*) into keys_count from jsonb_object_keys(value);
  if keys_count <> 7 or not (value ?& array['preset','style','order','hidden','headline','density','settings'])
    or jsonb_typeof(value->'order') is distinct from 'array'
    or jsonb_typeof(value->'hidden') is distinct from 'array' then return false; end if;
  options := value->'settings';
  if jsonb_typeof(options) is distinct from 'object' then return false; end if;
  if options ? 'design' then
    if jsonb_typeof(options->'design') is distinct from 'object' then return false; end if;
    if exists(select from jsonb_each(options->'design') d where jsonb_typeof(d.value)<>'string' or not (
      case when d.key=any(array['primary','secondary','background','surface','text','border','accent','button','hover']) then (d.value#>>'{}')~*'^#[0-9a-f]{6}$'
        when d.key in ('headingFont','bodyFont') then d.value#>>'{}' in ('system','serif')
        when d.key='size' then d.value#>>'{}' in ('14','16','18')
        when d.key='weight' then d.value#>>'{}' in ('400','500','600')
        when d.key='lineHeight' then d.value#>>'{}' in ('1.4','1.6','1.8')
        when d.key='buttonRadius' then d.value#>>'{}' in ('0','8','24')
        when d.key='buttonPadding' then d.value#>>'{}' in ('8','12','16')
        when d.key='header' then d.value#>>'{}' in ('normal','sticky')
        when d.key='entrance' then d.value#>>'{}' in ('none','fade','rise')
        when d.key='hoverEffect' then d.value#>>'{}' in ('none','lift')
        when d.key='scrollEffect' then d.value#>>'{}' in ('none','fade')
        when d.key='favicon' then d.value#>>'{}' in ('default','logo')
        else false end)) then return false; end if;
    options:=options-'design';
  end if;
  select count(*) into keys_count from jsonb_object_keys(options);
  grid := options->'columns';
  if keys_count <> 4 or not (options ?& array['font','radius','width','columns'])
    or jsonb_typeof(grid) is distinct from 'array' then return false; end if;
  if jsonb_array_length(grid) <> 3 or not (
    grid->0 in ('1'::jsonb,'2'::jsonb,'3'::jsonb,'4'::jsonb,'5'::jsonb,'6'::jsonb)
    and grid->1 in ('1'::jsonb,'2'::jsonb,'3'::jsonb,'4'::jsonb)
    and grid->2 in ('1'::jsonb,'2'::jsonb)) then return false; end if;
  return coalesce(value->>'preset' in ('green','orange','blue','rose')
    and value->>'style' in ('original','modern','cozy','minimal')
    and value->>'density' in ('compact','comfortable')
    and options->>'font' in ('system','serif')
    and options->>'radius' in ('soft','square')
    and options->>'width' in ('standard','wide')
    and jsonb_typeof(value->'headline') = 'string' and char_length(value->>'headline') <= 100
    and jsonb_array_length(value->'order')=4
    and value->'order' @> '["hero","menu","reviews","story"]'::jsonb
    and value->'hidden' <@ '["hero","reviews","story"]'::jsonb
    and jsonb_array_length(value->'hidden') = (select count(distinct j) from jsonb_array_elements(value->'hidden') j), false);
end;
$$;
create function public.store_theme_license_details(shop uuid) returns table(
 theme_id uuid,version_id uuid,theme_name text,version text,granted_at timestamptz,revoked_at timestamptz,
 purchase_id uuid,purchased_at timestamptz,activated_at timestamptz,active boolean
) language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_store_theme_permission(shop,'licenses');
 return query select l.theme_id,l.version_id,v.name,v.version,l.granted_at,l.revoked_at,l.purchase_id,p.confirmed_at,a.activated_at,coalesce(a.is_active,false)
 from public.storefront_theme_licenses l join public.storefront_theme_versions v on v.id=l.version_id and v.theme_id=l.theme_id
 left join public.storefront_theme_purchases p on p.id=l.purchase_id and p.store_id=l.store_id
 left join public.storefront_store_theme a on a.theme_id=l.theme_id and a.store_id=l.store_id
 where l.store_id=shop order by l.granted_at desc,l.theme_id;
end$$;
revoke all on function public.store_theme_license_details(uuid) from public,anon,authenticated;
grant execute on function public.store_theme_license_details(uuid) to authenticated;
commit;
