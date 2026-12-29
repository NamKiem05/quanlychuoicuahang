-- Platform admins decide whether a store may be listed in the customer app, 2026-12-29.
--
-- stores.show_in_app stays the one value every app list filters on (202612280002), so neither the list
-- functions nor the released app change. A row in store_app_blocks means GrowDesk hides the store: show_in_app
-- is false, the owner cannot switch it on, and the owner's own choice waits in owner_show_in_app until the
-- store is released. The store's website, table QR codes and direct links are not affected.
-- Rerunning: safe.

begin;

create table if not exists public.store_app_blocks (
  store_id uuid primary key references public.stores(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 5 and 300),
  owner_show_in_app boolean not null,
  hidden_by uuid references auth.users(id) on delete set null,
  hidden_at timestamptz not null default now()
);
comment on table public.store_app_blocks is 'Stores GrowDesk hides from the customer app; written only by admin_set_store_app_hidden.';
create index if not exists store_app_blocks_hidden_by_idx on public.store_app_blocks(hidden_by);

alter table public.store_app_blocks enable row level security;
revoke all on public.store_app_blocks from public, anon, authenticated;
-- Who hid the store stays in the admin activity log; the owner reads the reason only.
grant select (store_id, reason, owner_show_in_app, hidden_at) on public.store_app_blocks to authenticated;
grant all on public.store_app_blocks to service_role;
drop policy if exists store_app_blocks_read on public.store_app_blocks;
create policy store_app_blocks_read on public.store_app_blocks for select to authenticated using (
  (select public.has_platform_permission('stores.view'))
  or public.has_store_role(store_id, array['owner']::public.store_member_role[])
);

create or replace function public.admin_set_store_app_hidden(p_store_id uuid, p_hidden boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  shown boolean;
  clean_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.has_platform_permission('stores.manage') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_hidden is null or (p_hidden and char_length(clean_reason) not between 5 and 300) then
    raise exception 'invalid setting' using errcode = '22023';
  end if;
  -- The row lock keeps the owner's switch and this function from crossing.
  select show_in_app into shown from public.stores where id = p_store_id for update;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;

  if p_hidden then
    -- Hiding again only changes the reason: the owner's choice was saved the first time.
    insert into public.store_app_blocks(store_id, reason, owner_show_in_app, hidden_by)
      values (p_store_id, clean_reason, shown, (select auth.uid()))
      on conflict (store_id) do update set reason = excluded.reason, hidden_by = excluded.hidden_by, hidden_at = now();
    update public.stores set show_in_app = false where id = p_store_id and show_in_app;
  else
    delete from public.store_app_blocks where store_id = p_store_id returning owner_show_in_app into shown;
    if found then
      update public.stores set show_in_app = shown where id = p_store_id and show_in_app is distinct from shown;
    end if;
  end if;
end;
$$;
revoke all on function public.admin_set_store_app_hidden(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_store_app_hidden(uuid, boolean, text) to authenticated;

-- The owner's switch, as in 202612280002, now refused while GrowDesk hides the store.
create or replace function public.store_set_show_in_app(p_store_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_store_role(p_store_id, array['owner']::public.store_member_role[]) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_enabled is null then raise exception 'invalid setting' using errcode = '22023'; end if;
  perform 1 from public.stores where id = p_store_id for update;
  if exists (select 1 from public.store_app_blocks where store_id = p_store_id) then
    raise exception 'store_hidden_by_platform' using errcode = 'P0001';
  end if;
  update public.stores set show_in_app = p_enabled where id = p_store_id;
end;
$$;
revoke all on function public.store_set_show_in_app(uuid, boolean) from public, anon, authenticated;
grant execute on function public.store_set_show_in_app(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
